import { useEffect, useRef, useState } from 'react';
import { ArrowUp, ChevronDown, ChevronUp, Loader2, Plus, RotateCcw, Wrench } from 'lucide-react';
import type { Cart, Dish, GenieMessage, McpToolTrace, RestaurantWithStatus } from '../shared/types';
import { formatInr, HERO_FEAST_IMAGE, pickDishImage } from '../utils/format';
import { DishVisual } from './DishVisual';
import { LiveCartPanel } from './LiveCartPanel';

interface GenieWorkspaceProps {
  messages: GenieMessage[];
  isSending: boolean;
  onSendMessage: (prompt: string) => Promise<void>;
  onResetChat: () => void;
  cart: Cart | null;
  onUpdateQty: (dishId: string, quantity: number) => Promise<void>;
  onRemoveItem: (dishId: string) => Promise<void>;
  onClearCart: () => Promise<void>;
  onPlaceOrder: (payload: {
    deliveryAddress: string;
    paymentMethod: string;
    notes: string;
  }) => Promise<boolean>;
  onInspectDish: (dish: Dish) => void;
  onQuickAddDish: (dish: Dish) => Promise<void>;
  onOpenRestaurant: (restaurantId: string) => void;
  cities: string[];
}

const STARTER_PROMPTS = [
  'Find Jain dishes under ₹250 in Mumbai without nuts',
  'Show me open pure veg restaurants in Bengaluru',
  'What allergens are in Malvani Prawns Curry?',
  'Check if Mutton Rogan Josh is available right now',
];

function renderInlineMarkdown(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold text-[#1C1917]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={idx} className="font-mono text-[13px] bg-[#F5F5F4] px-1 py-0.5 rounded text-[#1C1917]">
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

function RichText({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 text-[15px] leading-relaxed text-[#292524]">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;
        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          return (
            <div key={i} className="flex gap-2 pl-1">
              <span className="text-[#C2410C] shrink-0">•</span>
              <span>{renderInlineMarkdown(trimmed.slice(2))}</span>
            </div>
          );
        }
        return <p key={i}>{renderInlineMarkdown(trimmed)}</p>;
      })}
    </div>
  );
}

function ToolTracePanel({ traces }: { traces: McpToolTrace[] }) {
  const [open, setOpen] = useState(false);
  if (traces.length === 0) return null;

  return (
    <div className="mt-2 border-t border-[#F5F5F4] pt-2">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#57534E] hover:text-[#1C1917] transition-colors"
      >
        <Wrench className="w-3 h-3" />
        <span>
          {traces.length} MCP tool call{traces.length > 1 ? 's' : ''}
        </span>
        {open ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
      </button>
      {open && (
        <div className="mt-2 space-y-1.5 bg-[#FAFAF9] border border-[#E7E5E4] rounded-lg p-3">
          {traces.map((t) => (
            <div key={t.id} className="text-xs font-mono space-y-0.5">
              <div className="flex items-center justify-between gap-2">
                <span className={t.isError ? 'text-[#B91C1C] font-medium' : 'text-[#1C1917] font-medium'}>
                  {t.name}
                </span>
                <span className="text-[#78716C] tabular-nums">
                  {t.durationMs !== undefined ? `${t.durationMs}ms` : 'running…'}
                </span>
              </div>
              {t.resultSummary && (
                <div className="text-[#57534E] font-sans">{t.resultSummary}</div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function GenieWorkspace({
  messages,
  isSending,
  onSendMessage,
  onResetChat,
  cart,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onPlaceOrder,
  onInspectDish,
  onQuickAddDish,
  onOpenRestaurant,
  cities,
}: GenieWorkspaceProps) {
  const [input, setInput] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isSending]);

  const submitPrompt = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isSending) return;
    setInput('');
    await onSendMessage(trimmed);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start">
      {/* Left: Genie conversation column */}
      <section className="flex flex-col bg-white border border-[#E7E5E4] rounded-xl overflow-hidden min-h-[calc(100vh-140px)] max-h-[calc(100vh-120px)]">
        {/* Conversation Header */}
        <div className="px-6 py-4 border-b border-[#E7E5E4] flex items-center justify-between gap-4 shrink-0">
          <div>
            <h1 className="font-display text-xl font-semibold text-[#1C1917] leading-tight">
              Genie Ordering Assistant
            </h1>
            <p className="text-xs text-[#57534E] mt-0.5">
              Live streaming chat connected to Twiggy MCP Server and Commerce API
            </p>
          </div>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={onResetChat}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#57534E] hover:text-[#1C1917] border border-[#E7E5E4] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              New chat
            </button>
          )}
        </div>

        {/* Messages / Welcome */}
        <div className="flex-1 overflow-y-auto thin-scroll px-6 py-6 space-y-6">
          {messages.length === 0 ? (
            <div className="space-y-6">
              <div className="relative rounded-xl overflow-hidden aspect-[16/7] min-h-[200px] bg-[#1C1917]">
                <DishVisual
                  src={HERO_FEAST_IMAGE}
                  alt="Curated Indian dishes spread across a limestone dining table"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />
                <div className="absolute bottom-5 left-6 right-6 text-white max-w-xl">
                  <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight leading-tight">
                    Tell Genie what you feel like eating.
                  </h2>
                  <p className="text-sm text-white/90 mt-1.5">
                    Search menus across {cities.length > 0 ? cities.join(', ') : '6 cities'}, filter Jain or spice levels, check allergens, and update your cart in real time.
                  </p>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-[#57534E] mb-3">Try asking Genie</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => onSendMessage(prompt)}
                      className="text-left px-4 py-3 text-sm text-[#1C1917] bg-[#FAFAF9] hover:bg-[#F5F5F4] border border-[#E7E5E4] rounded-lg transition-colors"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div key={msg.id} className={msg.role === 'user' ? 'flex justify-end' : 'space-y-3'}>
                {msg.role === 'user' ? (
                  <div className="max-w-[82%] px-4 py-2.5 bg-[#1C1917] text-white text-[15px] rounded-xl rounded-br-sm leading-relaxed">
                    {msg.text}
                  </div>
                ) : (
                  <div className="max-w-full space-y-3">
                    <div className="text-xs font-semibold text-[#C2410C]">Genie</div>
                    {msg.error ? (
                      <div className="px-4 py-3 bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-sm rounded-lg">
                        {msg.error}
                      </div>
                    ) : msg.text ? (
                      <RichText text={msg.text} />
                    ) : msg.isStreaming ? (
                      <div className="inline-flex items-center gap-2 text-sm text-[#57534E]">
                        <Loader2 className="w-4 h-4 animate-spin text-[#C2410C]" />
                        <span>Checking live menus and updating results…</span>
                      </div>
                    ) : null}

                    {/* Featured Restaurants returned by MCP */}
                    {msg.featuredRestaurants && msg.featuredRestaurants.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        {msg.featuredRestaurants.map((r: RestaurantWithStatus) => (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => onOpenRestaurant(r.id)}
                            className="text-left p-3.5 bg-[#FAFAF9] hover:bg-[#F5F5F4] border border-[#E7E5E4] rounded-lg transition-colors"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="font-medium text-sm text-[#1C1917] leading-snug">{r.name}</span>
                              <span className="font-mono text-xs text-[#57534E] shrink-0">{r.id}</span>
                            </div>
                            <div className="text-xs text-[#57534E] mt-1">
                              {r.city} · {r.cuisine.slice(0, 2).join(', ')} ·{' '}
                              <span className={r.isOpenNow ? 'text-[#15803D] font-medium' : 'text-[#B91C1C] font-medium'}>
                                {r.isOpenNow ? 'Open' : 'Closed'}
                              </span>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Featured Dishes returned by MCP */}
                    {msg.featuredDishes && msg.featuredDishes.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        {msg.featuredDishes.map((d: Dish) => (
                          <div
                            key={d.id}
                            className="flex gap-3 p-2.5 bg-[#FAFAF9] border border-[#E7E5E4] rounded-lg"
                          >
                            <button
                              type="button"
                              onClick={() => onInspectDish(d)}
                              className="w-20 h-20 rounded-md overflow-hidden shrink-0 bg-[#E7E5E4]"
                            >
                              <DishVisual src={pickDishImage(d)} alt={d.name} />
                            </button>
                            <div className="flex-1 min-w-0 flex flex-col justify-between">
                              <div>
                                <button
                                  type="button"
                                  onClick={() => onInspectDish(d)}
                                  className="text-left text-sm font-medium text-[#1C1917] hover:text-[#C2410C] line-clamp-1"
                                >
                                  {d.name}
                                </button>
                                <div className="text-[11px] text-[#57534E] mt-0.5 truncate">
                                  <span className={d.isVeg ? 'text-[#15803D]' : 'text-[#B91C1C]'}>
                                    {d.isVeg ? 'Veg' : 'Non-Veg'}
                                  </span>
                                  {d.isJain ? ' · Jain' : ''} · {d.spiceLevel}
                                </div>
                              </div>
                              <div className="flex items-center justify-between gap-2 mt-1">
                                <span className="font-mono text-sm font-medium text-[#1C1917] tabular-nums">
                                  {formatInr(d.price)}
                                </span>
                                <button
                                  type="button"
                                  disabled={!d.isAvailable}
                                  onClick={() => onQuickAddDish(d)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-[#C2410C] hover:bg-[#9A3412] disabled:bg-[#A8A29E] disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap"
                                >
                                  {d.isAvailable ? (
                                    <>
                                      <Plus className="w-3 h-3" /> Add
                                    </>
                                  ) : (
                                    'Sold out'
                                  )}
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {msg.toolTraces && <ToolTracePanel traces={msg.toolTraces} />}
                  </div>
                )}
              </div>
            ))
          )}
          <div ref={endRef} />
        </div>

        {/* Composer */}
        <form onSubmit={submitPrompt} className="p-4 border-t border-[#E7E5E4] bg-[#FAFAF9] shrink-0">
          <div className="flex items-center gap-2 bg-white border border-[#D6D3D1] rounded-xl px-3 py-2 focus-within:border-[#C2410C] transition-colors">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={isSending}
              placeholder="Ask for restaurants, Jain dishes, spice level, allergens, or add to cart…"
              className="flex-1 text-sm bg-transparent outline-none text-[#1C1917] placeholder:text-[#A8A29E]"
            />
            <button
              type="submit"
              disabled={isSending || !input.trim()}
              aria-label="Send message to Genie"
              className="w-9 h-9 rounded-lg bg-[#C2410C] hover:bg-[#9A3412] disabled:bg-[#D6D3D1] text-white flex items-center justify-center transition-colors shrink-0"
            >
              {isSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowUp className="w-4 h-4" />}
            </button>
          </div>
        </form>
      </section>

      {/* Right: Persistent Live Cart (sticky desktop) */}
      <aside className="lg:sticky lg:top-24 hidden lg:block h-[calc(100vh-140px)] max-h-[720px]">
        <LiveCartPanel
          cart={cart}
          onUpdateQty={onUpdateQty}
          onRemoveItem={onRemoveItem}
          onClearCart={onClearCart}
          onPlaceOrder={onPlaceOrder}
        />
      </aside>
    </div>
  );
}
