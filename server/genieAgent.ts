import { GoogleGenAI } from '@google/genai';
import type { Response } from 'express';
import type { Dish, McpToolTrace, RestaurantWithStatus } from '../src/shared/types.ts';
import { getOrCreateCart } from './commerceService.ts';
import { getDatasetInfo } from './db.ts';
import { MCP_TOOLS } from './mcpServer.ts';

let aiClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return aiClient;
}

function buildSystemInstruction(userId: string): string {
  const info = getDatasetInfo();
  const cities = info.cities.length > 0 ? info.cities.join(', ') : 'Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune';
  const datasetNote =
    info.source === 'sample_preview'
      ? `Currently loaded dataset: SAMPLE PREVIEW (${info.restaurantCount} restaurants, ${info.dishCount} dishes across ${cities}). Be transparent if asked about dataset size.`
      : `Currently loaded dataset: ${info.sourceLabel} (${info.restaurantCount} restaurants, ${info.dishCount} dishes across ${cities}).`;

  return [
    'You are **Genie**, the AI food ordering assistant for **Twiggy**.',
    datasetNote,
    `Active customer user_id: "${userId}". Always pass this user_id when calling cart or order tools.`,
    'You have real tools connected to the Twiggy MCP Server (Streamable HTTP) which queries the live Twiggy Commerce API and persistent SQLite database.',
    'STRICT GROUNDING RULES:',
    '1. NEVER invent restaurants, dishes, prices, IDs, ingredients, allergens, or opening hours. Always verify with tools first.',
    '2. When a user asks about allergens, Jain food (no onion/garlic/root veg), Veg/Non-Veg, spice level, price budget, or availability, call search_dishes or get_dish_details with the exact filters and clearly report the verified result.',
    '3. If a dish is unavailable (isAvailable: false) or a restaurant is closed (isOpenNow: false), state that clearly and offer open/available alternatives.',
    '4. Always quote dish IDs (e.g., D0001) and restaurant IDs (e.g., R001) cleanly alongside prices in INR (₹).',
    '5. When mutating the cart (add_to_cart, update_cart_item, remove_from_cart, clear_cart), confirm the exact updated cart subtotal, delivery fee, GST, and total.',
    '6. Keep responses warm, concise, and scannable with clean bullet points. No fake telemetry or robotic phrasing.',
  ].join('\n');
}

function getGeminiTools() {
  return MCP_TOOLS.map((tool) => ({
    type: 'function' as const,
    name: tool.name,
    description: tool.description,
    parameters: tool.inputSchema,
  }));
}

async function callMcpOverHttp(
  port: number,
  userId: string,
  name: string,
  args: Record<string, unknown>
): Promise<{ data: unknown; isError: boolean; durationMs: number }> {
  const started = Date.now();
  const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Twiggy-User': userId,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: Date.now(),
      method: 'tools/call',
      params: {
        name,
        arguments: { ...args, user_id: args.user_id ?? userId },
      },
    }),
  });

  const durationMs = Date.now() - started;
  if (!res.ok) {
    return {
      data: { error: `MCP HTTP ${res.status}` },
      isError: true,
      durationMs,
    };
  }
  const rpc = (await res.json()) as {
    result?: { structuredContent?: unknown; content?: Array<{ text?: string }>; isError?: boolean };
    error?: { message: string };
  };
  if (rpc.error) {
    return { data: { error: rpc.error.message }, isError: true, durationMs };
  }
  const data = rpc.result?.structuredContent ?? rpc.result?.content?.[0]?.text ?? null;
  return { data, isError: Boolean(rpc.result?.isError), durationMs };
}

function summarizeResult(toolName: string, data: unknown, isError: boolean): string {
  if (isError) {
    const msg = (data as { error?: string } | null)?.error;
    return msg ? `Error: ${msg}` : 'Tool error';
  }
  if (!data || typeof data !== 'object') return 'Done';
  const obj = data as Record<string, unknown>;
  if (toolName === 'search_restaurants' && Array.isArray(obj.restaurants)) {
    return `Found ${obj.total ?? obj.restaurants.length} restaurant(s)`;
  }
  if (toolName === 'search_dishes' && Array.isArray(obj.dishes)) {
    return `Found ${obj.total ?? obj.dishes.length} dish(es)`;
  }
  if (toolName === 'check_restaurant_status') {
    return obj.isOpenNow ? 'Open now' : 'Currently closed';
  }
  if (['get_cart', 'add_to_cart', 'update_cart_item', 'remove_from_cart', 'clear_cart'].includes(toolName)) {
    return `Cart: ${obj.itemCount ?? 0} item(s) · ₹${obj.total ?? 0}`;
  }
  if (toolName === 'place_order' && obj.id) {
    return `Order placed: ${obj.id}`;
  }
  if (toolName === 'get_dish_details' && obj.name) {
    return `${obj.id}: ${obj.name} (₹${obj.price})`;
  }
  if (toolName === 'get_restaurant_details' && obj.name) {
    return `${obj.id}: ${obj.name} (${obj.menuTotal ?? 0} dishes)`;
  }
  return 'OK';
}

function writeSse(res: Response, event: string, data: unknown) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export interface ChatTurnMessage {
  role: 'user' | 'assistant';
  text: string;
}

export async function streamGenieChat(
  res: Response,
  options: {
    userId: string;
    message: string;
    history: ChatTurnMessage[];
    port: number;
  }
) {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  if (!process.env.GEMINI_API_KEY) {
    writeSse(res, 'error', {
      message: 'GEMINI_API_KEY is not configured. Please check Settings > Secrets.',
    });
    res.end();
    return;
  }

  const ai = getAiClient();
  const systemInstruction = buildSystemInstruction(options.userId);
  const tools = getGeminiTools();

  const recentHistory = (options.history ?? []).slice(-10);
  type InteractionStepInput =
    | { type: 'user_input'; content: Array<{ type: 'text'; text: string }> }
    | { type: 'model_output'; content: Array<{ type: 'text'; text: string }> }
    | { type: 'function_result'; call_id: string; name: string; result: string }
    | Record<string, unknown>;

  const conversationInput: InteractionStepInput[] = [];
  for (const h of recentHistory) {
    if (!h.text?.trim()) continue;
    if (h.role === 'user') {
      conversationInput.push({ type: 'user_input', content: [{ type: 'text', text: h.text }] });
    } else {
      conversationInput.push({ type: 'model_output', content: [{ type: 'text', text: h.text }] });
    }
  }
  conversationInput.push({
    type: 'user_input',
    content: [{ type: 'text', text: options.message }],
  });

  const featuredDishesMap = new Map<string, Dish>();
  const featuredRestaurantsMap = new Map<string, RestaurantWithStatus>();
  const toolTraces: McpToolTrace[] = [];
  const mutatingCartTools = new Set([
    'add_to_cart',
    'update_cart_item',
    'remove_from_cart',
    'clear_cart',
    'place_order',
  ]);

  try {
    const MAX_LOOPS = 6;
    let finalOutputText = '';
    let streamedAnyDelta = false;

    for (let loop = 0; loop < MAX_LOOPS; loop += 1) {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: conversationInput as never,
        system_instruction: systemInstruction,
        tools,
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const steps = (interaction.steps ?? []) as Array<Record<string, unknown>>;
      const functionCalls = steps.filter(
        (step) => step.type === 'function_call'
      ) as Array<{ type: 'function_call'; id: string; name: string; arguments: Record<string, unknown> }>;

      if (functionCalls.length === 0) {
        finalOutputText = interaction.output_text ?? '';
        break;
      }

      // Preserve model steps verbatim (thought signatures + function calls)
      conversationInput.push(...steps);

      const resultSteps: InteractionStepInput[] = [];
      for (const call of functionCalls) {
        const callArgs = (call.arguments ?? {}) as Record<string, unknown>;
        const trace: McpToolTrace = {
          id: call.id,
          name: call.name,
          args: callArgs,
        };
        writeSse(res, 'tool_call', trace);

        const mcpRes = await callMcpOverHttp(options.port, options.userId, call.name, callArgs);
        trace.durationMs = mcpRes.durationMs;
        trace.isError = mcpRes.isError;
        trace.resultSummary = summarizeResult(call.name, mcpRes.data, mcpRes.isError);
        trace.rawResult = mcpRes.data;
        toolTraces.push(trace);

        writeSse(res, 'tool_result', trace);

        // Extract rich structured cards for UI
        if (!mcpRes.isError && mcpRes.data && typeof mcpRes.data === 'object') {
          const obj = mcpRes.data as Record<string, unknown>;
          if (call.name === 'search_dishes' && Array.isArray(obj.dishes)) {
            for (const d of obj.dishes.slice(0, 6) as Dish[]) {
              if (d?.id) featuredDishesMap.set(d.id, d);
            }
          } else if (call.name === 'get_dish_details' && obj.id) {
            featuredDishesMap.set(String(obj.id), obj as unknown as Dish);
          } else if (call.name === 'search_restaurants' && Array.isArray(obj.restaurants)) {
            for (const r of obj.restaurants.slice(0, 4) as RestaurantWithStatus[]) {
              if (r?.id) featuredRestaurantsMap.set(r.id, r);
            }
          }
          if (mutatingCartTools.has(call.name)) {
            const cart = getOrCreateCart(options.userId);
            writeSse(res, 'cart_updated', cart);
          }
        }

        resultSteps.push({
          type: 'function_result',
          call_id: call.id,
          name: call.name,
          result: JSON.stringify(mcpRes.data),
        });
      }

      conversationInput.push(...resultSteps);
    }

    if (featuredDishesMap.size > 0) {
      writeSse(res, 'featured_dishes', Array.from(featuredDishesMap.values()).slice(0, 6));
    }
    if (featuredRestaurantsMap.size > 0) {
      writeSse(res, 'featured_restaurants', Array.from(featuredRestaurantsMap.values()).slice(0, 4));
    }

    if (finalOutputText) {
      // Stream incremental chunks so the UI renders smoothly word-by-word
      const tokens = finalOutputText.match(/\S+\s*/g) ?? [finalOutputText];
      for (const chunk of tokens) {
        writeSse(res, 'delta', { text: chunk });
        streamedAnyDelta = true;
      }
    } else if (!streamedAnyDelta) {
      // Fallback true stream request if tool loop ended without trailing text
      const stream = await ai.interactions.create({
        model: 'gemini-helium',
        input: conversationInput as never,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: 'low' },
        stream: true,
        store: false,
      });
      for await (const event of stream) {
        if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
          writeSse(res, 'delta', { text: event.delta.text });
        }
      }
    }

    const latestCart = getOrCreateCart(options.userId);
    writeSse(res, 'cart_updated', latestCart);
    writeSse(res, 'done', { toolCount: toolTraces.length });
    res.end();
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Genie encountered an error while responding.';
    let userMsg = rawMsg;
    if (/PERMISSION_DENIED|API_KEY_INVALID|403|400/.test(rawMsg) && /key/i.test(rawMsg)) {
      userMsg = 'Invalid or missing Gemini API key. Please check Settings > Secrets.';
    } else if (/RESOURCE_EXHAUSTED|429/.test(rawMsg)) {
      userMsg = 'Gemini API quota reached (429). Please retry shortly or check Settings > Secrets.';
    }
    writeSse(res, 'error', { message: userMsg });
    res.end();
  }
}
