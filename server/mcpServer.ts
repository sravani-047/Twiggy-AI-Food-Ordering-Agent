import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import type { McpToolDefinition } from '../src/shared/types.ts';
import {
  addItemToCart,
  clearCart,
  getDishDetails,
  getOrCreateCart,
  getOrderById,
  getRestaurantDetails,
  listOrders,
  listRestaurants,
  placeOrder,
  removeCartItem,
  searchDishes,
  updateCartItemQuantity,
  updateOrderStatus,
} from './commerceService.ts';

/**
 * Twiggy Streamable HTTP Model Context Protocol (MCP) Server
 * Spec version: 2025-03-26
 * Supports POST /mcp with JSON-RPC 2.0, application/json or text/event-stream SSE responses.
 */
export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'search_restaurants',
    description:
      'List or search Twiggy restaurants. Filter by city, cuisine, name keyword, pure vegetarian flag, Jain options, minimum rating, or whether currently open.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional search keyword matching name, locality, or cuisine.' },
        city: { type: 'string', description: 'City name (e.g., Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune).' },
        cuisine: { type: 'string', description: 'Cuisine filter (e.g., South Indian, Biryani, Jain, Mughlai).' },
        pure_veg: { type: 'boolean', description: 'If true, return only pure vegetarian restaurants.' },
        jain_only: { type: 'boolean', description: 'If true, return only restaurants with Jain menu options.' },
        open_now: { type: 'boolean', description: 'If true, return only restaurants currently open.' },
        min_rating: { type: 'number', description: 'Minimum restaurant rating (e.g., 4.5).' },
        limit: { type: 'integer', description: 'Maximum results to return (default 15, max 50).' },
      },
    },
  },
  {
    name: 'get_restaurant_details',
    description: 'Get full details and menu categories for a specific restaurant by ID (e.g., R001).',
    inputSchema: {
      type: 'object',
      properties: {
        restaurant_id: { type: 'string', description: 'Restaurant ID such as R001.' },
      },
      required: ['restaurant_id'],
    },
  },
  {
    name: 'check_restaurant_status',
    description: 'Check whether a restaurant is currently open or closed based on its dataset operating hours.',
    inputSchema: {
      type: 'object',
      properties: {
        restaurant_id: { type: 'string', description: 'Restaurant ID such as R001.' },
        at_time: { type: 'string', description: 'Optional 24-hour time HH:MM in IST to check.' },
      },
      required: ['restaurant_id'],
    },
  },
  {
    name: 'search_dishes',
    description:
      'Search and filter menu dishes by keyword, restaurant, city, price range, Veg/Non-Veg, Jain, spice level, availability, included ingredient, or excluded allergens.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Dish name, category, description, or ingredient keyword.' },
        restaurant_id: { type: 'string', description: 'Filter dishes belonging to a specific restaurant ID (e.g., R004).' },
        city: { type: 'string', description: 'City name filter.' },
        category: { type: 'string', description: 'Dish category (e.g., Biryani, Dosa, Curries, Thali, Desserts).' },
        min_price: { type: 'number', description: 'Minimum price in INR.' },
        max_price: { type: 'number', description: 'Maximum price in INR.' },
        is_veg: { type: 'boolean', description: 'True for vegetarian dishes, false for non-vegetarian dishes.' },
        is_jain: { type: 'boolean', description: 'True for Jain (no onion/garlic/root veg) dishes.' },
        spice_level: { type: 'string', description: 'Spice level filter: None, Mild, Medium, Hot, or Extra Hot.' },
        available_only: { type: 'boolean', description: 'Filter by availability (true = available to order).' },
        exclude_allergens: {
          type: 'array',
          items: { type: 'string' },
          description: 'List of allergens to exclude (e.g., ["nuts", "dairy", "gluten", "peanuts", "shellfish", "soy"]).',
        },
        include_ingredient: { type: 'string', description: 'Dish must include this ingredient.' },
        exclude_ingredient: { type: 'string', description: 'Dish must NOT include this ingredient.' },
        limit: { type: 'integer', description: 'Maximum dishes to return (default 15, max 40).' },
      },
    },
  },
  {
    name: 'get_dish_details',
    description: 'Get full details of a dish by ID (e.g., D0001), including exact ingredients, allergens, spice level, price, and availability.',
    inputSchema: {
      type: 'object',
      properties: {
        dish_id: { type: 'string', description: 'Dish ID such as D0001.' },
      },
      required: ['dish_id'],
    },
  },
  {
    name: 'get_cart',
    description: 'Get the user-specific live cart with all items, quantities, subtotal, delivery fee, tax, and total.',
    inputSchema: {
      type: 'object',
      properties: {
        user_id: { type: 'string', description: 'User ID owning the cart (defaults to current session user).' },
      },
    },
  },
  {
    name: 'add_to_cart',
    description: 'Add a dish to the user cart by dish_id and quantity. Checks availability and recalculates subtotal/tax/total.',
    inputSchema: {
      type: 'object',
      properties: {
        user_id: { type: 'string', description: 'User ID owning the cart.' },
        dish_id: { type: 'string', description: 'Dish ID to add (e.g., D0019).' },
        quantity: { type: 'integer', description: 'Quantity to add (1–20, default 1).' },
        special_instructions: { type: 'string', description: 'Optional kitchen instructions.' },
        replace_if_different_restaurant: {
          type: 'boolean',
          description: 'Set true only when user confirms replacing items from a different restaurant.',
        },
      },
      required: ['dish_id'],
    },
  },
  {
    name: 'update_cart_item',
    description: 'Update the quantity of a dish in the user cart (quantity 0 removes it).',
    inputSchema: {
      type: 'object',
      properties: {
        user_id: { type: 'string', description: 'User ID owning the cart.' },
        dish_id: { type: 'string', description: 'Dish ID in the cart.' },
        quantity: { type: 'integer', description: 'New quantity (0 to remove).' },
      },
      required: ['dish_id', 'quantity'],
    },
  },
  {
    name: 'remove_from_cart',
    description: 'Remove a dish completely from the user cart.',
    inputSchema: {
      type: 'object',
      properties: {
        user_id: { type: 'string', description: 'User ID owning the cart.' },
        dish_id: { type: 'string', description: 'Dish ID to remove.' },
      },
      required: ['dish_id'],
    },
  },
  {
    name: 'clear_cart',
    description: 'Remove all items from the user cart.',
    inputSchema: {
      type: 'object',
      properties: {
        user_id: { type: 'string', description: 'User ID owning the cart.' },
      },
    },
  },
  {
    name: 'place_order',
    description: 'Place an order using the current user cart contents.',
    inputSchema: {
      type: 'object',
      properties: {
        user_id: { type: 'string', description: 'User ID owning the cart.' },
        delivery_address: { type: 'string', description: 'Delivery street address.' },
        payment_method: { type: 'string', description: 'Payment method (UPI, Card, Cash on Delivery).' },
        notes: { type: 'string', description: 'Optional delivery notes.' },
      },
      required: ['delivery_address'],
    },
  },
  {
    name: 'list_orders',
    description: 'List past and active orders for a user.',
    inputSchema: {
      type: 'object',
      properties: {
        user_id: { type: 'string', description: 'User ID whose orders to fetch.' },
      },
    },
  },
  {
    name: 'get_order_details',
    description: 'Retrieve full receipt and live status for a specific order ID.',
    inputSchema: {
      type: 'object',
      properties: {
        order_id: { type: 'string', description: 'Order ID (e.g., ORD-...).' },
      },
      required: ['order_id'],
    },
  },
  {
    name: 'cancel_order',
    description: 'Cancel an existing order by order ID.',
    inputSchema: {
      type: 'object',
      properties: {
        order_id: { type: 'string', description: 'Order ID to cancel.' },
      },
      required: ['order_id'],
    },
  },
];

export async function executeMcpTool(
  toolName: string,
  rawArgs: Record<string, unknown>,
  defaultUserId: string = 'guest'
): Promise<{ content: Array<{ type: 'text'; text: string }>; isError: boolean; data: unknown }> {
  const args = rawArgs ?? {};
  const userId = String(args.user_id || defaultUserId || 'guest');

  try {
    let data: unknown;
    switch (toolName) {
      case 'search_restaurants': {
        data = listRestaurants({
          query: typeof args.query === 'string' ? args.query : undefined,
          city: typeof args.city === 'string' ? args.city : undefined,
          cuisine: typeof args.cuisine === 'string' ? args.cuisine : undefined,
          pureVeg: typeof args.pure_veg === 'boolean' ? args.pure_veg : undefined,
          jainOnly: typeof args.jain_only === 'boolean' ? args.jain_only : undefined,
          openNow: typeof args.open_now === 'boolean' ? args.open_now : undefined,
          minRating: typeof args.min_rating === 'number' ? args.min_rating : undefined,
          limit: typeof args.limit === 'number' ? Math.min(50, Math.max(1, args.limit)) : 15,
        });
        break;
      }
      case 'get_restaurant_details': {
        const rest = getRestaurantDetails(String(args.restaurant_id ?? ''));
        if (!rest) {
          return {
            isError: true,
            data: { error: `Restaurant ${args.restaurant_id} not found.` },
            content: [{ type: 'text', text: JSON.stringify({ error: `Restaurant ${args.restaurant_id} not found.` }) }],
          };
        }
        data = { ...rest, menu: rest.menu.slice(0, 30), menuTotal: rest.menu.length };
        break;
      }
      case 'check_restaurant_status': {
        const rest = getRestaurantDetails(
          String(args.restaurant_id ?? ''),
          typeof args.at_time === 'string' ? args.at_time : undefined
        );
        if (!rest) {
          return {
            isError: true,
            data: { error: `Restaurant ${args.restaurant_id} not found.` },
            content: [{ type: 'text', text: JSON.stringify({ error: `Restaurant ${args.restaurant_id} not found.` }) }],
          };
        }
        data = {
          restaurantId: rest.id,
          name: rest.name,
          city: rest.city,
          openTime: rest.openTime,
          closeTime: rest.closeTime,
          isOpenNow: rest.isOpenNow,
          reason: rest.openStatusReason,
        };
        break;
      }
      case 'search_dishes': {
        const result = searchDishes({
          query: typeof args.query === 'string' ? args.query : undefined,
          restaurantId: typeof args.restaurant_id === 'string' ? args.restaurant_id : undefined,
          city: typeof args.city === 'string' ? args.city : undefined,
          category: typeof args.category === 'string' ? args.category : undefined,
          minPrice: typeof args.min_price === 'number' ? args.min_price : undefined,
          maxPrice: typeof args.max_price === 'number' ? args.max_price : undefined,
          isVeg: typeof args.is_veg === 'boolean' ? args.is_veg : undefined,
          isJain: typeof args.is_jain === 'boolean' ? args.is_jain : undefined,
          spiceLevel: typeof args.spice_level === 'string' ? args.spice_level : undefined,
          availableOnly: typeof args.available_only === 'boolean' ? args.available_only : undefined,
          excludeAllergens: Array.isArray(args.exclude_allergens)
            ? args.exclude_allergens.map((x) => String(x))
            : undefined,
          includeIngredient: typeof args.include_ingredient === 'string' ? args.include_ingredient : undefined,
          excludeIngredient: typeof args.exclude_ingredient === 'string' ? args.exclude_ingredient : undefined,
          limit: typeof args.limit === 'number' ? Math.min(40, Math.max(1, args.limit)) : 15,
        });
        data = { total: result.total, dishes: result.dishes };
        break;
      }
      case 'get_dish_details': {
        const dish = getDishDetails(String(args.dish_id ?? ''));
        if (!dish) {
          return {
            isError: true,
            data: { error: `Dish ${args.dish_id} not found.` },
            content: [{ type: 'text', text: JSON.stringify({ error: `Dish ${args.dish_id} not found.` }) }],
          };
        }
        data = dish;
        break;
      }
      case 'get_cart': {
        data = getOrCreateCart(userId);
        break;
      }
      case 'add_to_cart': {
        const res = addItemToCart(
          userId,
          String(args.dish_id ?? ''),
          typeof args.quantity === 'number' ? args.quantity : 1,
          typeof args.special_instructions === 'string' ? args.special_instructions : undefined,
          Boolean(args.replace_if_different_restaurant)
        );
        if (res.error) {
          return {
            isError: true,
            data: res,
            content: [{ type: 'text', text: JSON.stringify(res) }],
          };
        }
        data = res.cart;
        break;
      }
      case 'update_cart_item': {
        data = updateCartItemQuantity(userId, String(args.dish_id ?? ''), Number(args.quantity ?? 0));
        break;
      }
      case 'remove_from_cart': {
        data = removeCartItem(userId, String(args.dish_id ?? ''));
        break;
      }
      case 'clear_cart': {
        data = clearCart(userId);
        break;
      }
      case 'place_order': {
        const res = placeOrder(
          userId,
          String(args.delivery_address ?? ''),
          typeof args.payment_method === 'string' ? args.payment_method : 'UPI',
          typeof args.notes === 'string' ? args.notes : undefined
        );
        if (res.error) {
          return {
            isError: true,
            data: res,
            content: [{ type: 'text', text: JSON.stringify(res) }],
          };
        }
        data = res.order;
        break;
      }
      case 'list_orders': {
        data = { orders: listOrders(userId) };
        break;
      }
      case 'get_order_details': {
        const order = getOrderById(String(args.order_id ?? ''));
        if (!order) {
          return {
            isError: true,
            data: { error: `Order ${args.order_id} not found.` },
            content: [{ type: 'text', text: JSON.stringify({ error: `Order ${args.order_id} not found.` }) }],
          };
        }
        data = order;
        break;
      }
      case 'cancel_order': {
        const order = updateOrderStatus(String(args.order_id ?? ''), 'CANCELLED');
        if (!order) {
          return {
            isError: true,
            data: { error: `Order ${args.order_id} not found.` },
            content: [{ type: 'text', text: JSON.stringify({ error: `Order ${args.order_id} not found.` }) }],
          };
        }
        data = order;
        break;
      }
      default:
        return {
          isError: true,
          data: { error: `Unknown MCP tool: ${toolName}` },
          content: [{ type: 'text', text: JSON.stringify({ error: `Unknown MCP tool: ${toolName}` }) }],
        };
    }

    return {
      isError: false,
      data,
      content: [{ type: 'text', text: JSON.stringify(data) }],
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected tool execution error';
    return {
      isError: true,
      data: { error: message },
      content: [{ type: 'text', text: JSON.stringify({ error: message }) }],
    };
  }
}

const sessions = new Map<string, { createdAt: string; lastSeen: string }>();

function sendRpcResponse(req: Request, res: Response, payload: Record<string, unknown>, sessionId?: string) {
  if (sessionId) {
    res.setHeader('Mcp-Session-Id', sessionId);
  }
  const accept = req.headers.accept ?? '';
  if (accept.includes('text/event-stream') && !accept.includes('application/json')) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.write(`event: message\ndata: ${JSON.stringify(payload)}\n\n`);
    res.end();
    return;
  }
  res.json(payload);
}

export async function handleMcpPost(req: Request, res: Response) {
  const body = req.body as {
    jsonrpc?: string;
    id?: string | number | null;
    method?: string;
    params?: Record<string, unknown>;
  };

  if (!body || typeof body !== 'object' || body.jsonrpc !== '2.0' || !body.method) {
    res.status(400).json({
      jsonrpc: '2.0',
      id: body?.id ?? null,
      error: { code: -32600, message: 'Invalid JSON-RPC 2.0 Request' },
    });
    return;
  }

  let sessionId = (req.headers['mcp-session-id'] as string | undefined) || undefined;
  if (body.method === 'initialize' && !sessionId) {
    sessionId = crypto.randomUUID();
    sessions.set(sessionId, { createdAt: new Date().toISOString(), lastSeen: new Date().toISOString() });
  } else if (sessionId && sessions.has(sessionId)) {
    sessions.get(sessionId)!.lastSeen = new Date().toISOString();
  }

  if (body.method === 'notifications/initialized') {
    res.status(202).end();
    return;
  }

  if (body.method === 'ping') {
    sendRpcResponse(req, res, { jsonrpc: '2.0', id: body.id ?? null, result: {} }, sessionId);
    return;
  }

  if (body.method === 'initialize') {
    sendRpcResponse(
      req,
      res,
      {
        jsonrpc: '2.0',
        id: body.id ?? null,
        result: {
          protocolVersion: '2025-03-26',
          capabilities: {
            tools: { listChanged: false },
          },
          serverInfo: {
            name: 'twiggy-mcp-server',
            version: '1.0.0',
          },
        },
      },
      sessionId
    );
    return;
  }

  if (body.method === 'tools/list') {
    sendRpcResponse(
      req,
      res,
      {
        jsonrpc: '2.0',
        id: body.id ?? null,
        result: {
          tools: MCP_TOOLS,
        },
      },
      sessionId
    );
    return;
  }

  if (body.method === 'tools/call') {
    const params = (body.params ?? {}) as { name?: string; arguments?: Record<string, unknown> };
    if (!params.name) {
      sendRpcResponse(
        req,
        res,
        {
          jsonrpc: '2.0',
          id: body.id ?? null,
          error: { code: -32602, message: 'Missing tool name' },
        },
        sessionId
      );
      return;
    }

    const headerUser = (req.headers['x-twiggy-user'] as string | undefined) || 'guest';
    const result = await executeMcpTool(params.name, params.arguments ?? {}, headerUser);
    sendRpcResponse(
      req,
      res,
      {
        jsonrpc: '2.0',
        id: body.id ?? null,
        result: {
          content: result.content,
          structuredContent: result.data,
          isError: result.isError,
        },
      },
      sessionId
    );
    return;
  }

  sendRpcResponse(
    req,
    res,
    {
      jsonrpc: '2.0',
      id: body.id ?? null,
      error: { code: -32601, message: `Method not found: ${body.method}` },
    },
    sessionId
  );
}

export function handleMcpDelete(req: Request, res: Response) {
  const sessionId = req.headers['mcp-session-id'] as string | undefined;
  if (sessionId) sessions.delete(sessionId);
  res.status(204).end();
}
