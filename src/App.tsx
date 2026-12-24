import { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type {
  Cart,
  DatasetInfo,
  Dish,
  GenieMessage,
  McpToolTrace,
  Order,
  OrderStatus,
  RestaurantWithStatus,
} from './shared/types';
import { DatasetAndApiView } from './components/DatasetAndApiView';
import { DishDetailModal } from './components/DishDetailModal';
import { GenieWorkspace } from './components/GenieWorkspace';
import { Header, type NavTab } from './components/Header';
import { LiveCartPanel } from './components/LiveCartPanel';
import { OrdersView } from './components/OrdersView';
import { RestaurantsView } from './components/RestaurantsView';
import { getOrCreateUserId } from './utils/format';

export default function App() {
  const [userId] = useState<string>(() => getOrCreateUserId());
  const [activeTab, setActiveTab] = useState<NavTab>('genie');
  const [dataset, setDataset] = useState<DatasetInfo | null>(null);
  const [sampleBannerDismissed, setSampleBannerDismissed] = useState(false);

  const [cart, setCart] = useState<Cart | null>(null);
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);

  const [orders, setOrders] = useState<Order[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);

  const [inspectedDish, setInspectedDish] = useState<Dish | null>(null);
  const [initialRestaurantId, setInitialRestaurantId] = useState<string | null>(null);

  const [messages, setMessages] = useState<GenieMessage[]>([]);
  const [isSending, setIsSending] = useState(false);

  const [toast, setToast] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const showToast = useCallback((text: string, type: 'ok' | 'error' = 'ok') => {
    setToast({ text, type });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3600);
  }, []);

  const fetchDataset = useCallback(async () => {
    const res = await fetch('/api/dataset');
    if (res.ok) {
      setDataset(await res.json());
    }
  }, []);

  const fetchCart = useCallback(async () => {
    const res = await fetch(`/api/v1/carts/${encodeURIComponent(userId)}`);
    if (res.ok) {
      setCart(await res.json());
    }
  }, [userId]);

  const fetchOrders = useCallback(async () => {
    setOrdersLoading(true);
    try {
      const res = await fetch(`/api/v1/orders?user_id=${encodeURIComponent(userId)}`);
      if (res.ok) {
        const data = await res.json();
        setOrders(data.orders ?? []);
      }
    } finally {
      setOrdersLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    fetchDataset();
    fetchCart();
    fetchOrders();
  }, [fetchDataset, fetchCart, fetchOrders]);

  // Cart mutations
  const handleAddToCart = async (
    dish: Dish,
    quantity: number = 1,
    notes: string = '',
    replaceIfConflict: boolean = false
  ) => {
    const res = await fetch(`/api/v1/carts/${encodeURIComponent(userId)}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dish_id: dish.id,
        quantity,
        special_instructions: notes || undefined,
        replace_if_different_restaurant: replaceIfConflict,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      if (res.status === 409 && !replaceIfConflict) {
        // Surface clear actionable toast without blocking alert()
        showToast(`${data.error} Clear cart to switch restaurants.`, 'error');
        setCartDrawerOpen(true);
        return;
      }
      showToast(data.error || 'Could not add item to cart.', 'error');
      return;
    }
    setCart(data);
    showToast(`Added ${quantity}× ${dish.name} to cart.`);
  };

  const handleUpdateQty = async (dishId: string, quantity: number) => {
    const res = await fetch(
      `/api/v1/carts/${encodeURIComponent(userId)}/items/${encodeURIComponent(dishId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quantity }),
      }
    );
    if (res.ok) setCart(await res.json());
  };

  const handleRemoveItem = async (dishId: string) => {
    const res = await fetch(
      `/api/v1/carts/${encodeURIComponent(userId)}/items/${encodeURIComponent(dishId)}`,
      { method: 'DELETE' }
    );
    if (res.ok) setCart(await res.json());
  };

  const handleClearCart = async () => {
    const res = await fetch(`/api/v1/carts/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      setCart(await res.json());
      showToast('Cart cleared.');
    }
  };

  const handlePlaceOrder = async (payload: {
    deliveryAddress: string;
    paymentMethod: string;
    notes: string;
  }): Promise<boolean> => {
    const res = await fetch('/api/v1/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_id: userId,
        delivery_address: payload.deliveryAddress,
        payment_method: payload.paymentMethod,
        notes: payload.notes || undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || 'Could not place order.', 'error');
      return false;
    }
    await fetchCart();
    await fetchOrders();
    setCartDrawerOpen(false);
    setActiveTab('orders');
    showToast(`Order ${data.id} confirmed.`);
    return true;
  };

  const handleCancelOrder = async (orderId: string) => {
    const res = await fetch(`/api/v1/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: 'POST',
    });
    if (res.ok) {
      await fetchOrders();
      showToast(`Order ${orderId} cancelled.`);
    }
  };

  const handleAdvanceOrderStatus = async (orderId: string, status: OrderStatus) => {
    const res = await fetch(`/api/v1/orders/${encodeURIComponent(orderId)}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      await fetchOrders();
      showToast(`Order ${orderId} updated.`);
    }
  };

  // Genie streaming SSE chat
  const handleSendMessage = useCallback(
    async (prompt: string) => {
      const userMsg: GenieMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: prompt,
        timestamp: new Date().toISOString(),
      };
      const assistantId = `a-${Date.now() + 1}`;
      const assistantPlaceholder: GenieMessage = {
        id: assistantId,
        role: 'assistant',
        text: '',
        toolTraces: [],
        timestamp: new Date().toISOString(),
        isStreaming: true,
      };

      const historyPayload = messages
        .filter((m) => m.text && !m.error)
        .slice(-10)
        .map((m) => ({ role: m.role, text: m.text }));

      setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
      setIsSending(true);

      const updateAssistant = (updater: (msg: GenieMessage) => GenieMessage) => {
        setMessages((prev) => prev.map((m) => (m.id === assistantId ? updater(m) : m)));
      };

      try {
        const res = await fetch('/api/genie/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: prompt, history: historyPayload, userId }),
        });

        if (!res.ok || !res.body) {
          const errText = await res.text();
          throw new Error(errText || `Server returned ${res.status}`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const events = buffer.split('\n\n');
          buffer = events.pop() ?? '';

          for (const rawBlock of events) {
            const lines = rawBlock.split('\n');
            let eventType = 'message';
            let dataLine = '';
            for (const line of lines) {
              if (line.startsWith('event:')) eventType = line.slice(6).trim();
              if (line.startsWith('data:')) dataLine += line.slice(5).trim();
            }
            if (!dataLine) continue;
            let parsed: unknown;
            try {
              parsed = JSON.parse(dataLine);
            } catch {
              continue;
            }

            if (eventType === 'delta') {
              const { text } = parsed as { text?: string };
              if (text) {
                updateAssistant((m) => ({ ...m, text: m.text + text }));
              }
            } else if (eventType === 'tool_call') {
              const trace = parsed as McpToolTrace;
              updateAssistant((m) => ({
                ...m,
                toolTraces: [...(m.toolTraces ?? []), trace],
              }));
            } else if (eventType === 'tool_result') {
              const trace = parsed as McpToolTrace;
              updateAssistant((m) => ({
                ...m,
                toolTraces: (m.toolTraces ?? []).map((t) => (t.id === trace.id ? trace : t)),
              }));
            } else if (eventType === 'featured_dishes') {
              updateAssistant((m) => ({ ...m, featuredDishes: parsed as Dish[] }));
            } else if (eventType === 'featured_restaurants') {
              updateAssistant((m) => ({
                ...m,
                featuredRestaurants: parsed as RestaurantWithStatus[],
              }));
            } else if (eventType === 'cart_updated') {
              setCart(parsed as Cart);
              fetchOrders();
            } else if (eventType === 'error') {
              const { message } = parsed as { message?: string };
              updateAssistant((m) => ({
                ...m,
                error: message || 'Genie encountered an error.',
                isStreaming: false,
              }));
            } else if (eventType === 'done') {
              updateAssistant((m) => ({ ...m, isStreaming: false }));
            }
          }
        }
        updateAssistant((m) => ({ ...m, isStreaming: false }));
      } catch (err) {
        updateAssistant((m) => ({
          ...m,
          error: err instanceof Error ? err.message : 'Unable to reach Genie right now.',
          isStreaming: false,
        }));
      } finally {
        setIsSending(false);
      }
    },
    [messages, userId, fetchOrders]
  );

  const handleOpenRestaurant = (restaurantId: string) => {
    setInitialRestaurantId(restaurantId);
    setActiveTab('restaurants');
  };

  const handleRunIntentInGenie = (utterance: string) => {
    setActiveTab('genie');
    window.setTimeout(() => {
      handleSendMessage(utterance);
    }, 60);
  };

  const cities = dataset?.cities ?? [];

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAF9] text-[#1C1917]">
      <Header
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        cartCount={cart?.itemCount ?? 0}
        cartTotal={cart?.total ?? 0}
        onOpenCart={() => setCartDrawerOpen(true)}
      />

      {/* Slim honest dataset notice when Sample Preview is active */}
      {dataset?.source === 'sample_preview' && !sampleBannerDismissed && (
        <div className="bg-[#FFF7ED] border-b border-[#FED7AA]">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-2 flex items-center justify-between gap-4 text-xs text-[#9A3412]">
            <span>
              Sample preview loaded ({dataset.restaurantCount} restaurants · {dataset.dishCount} dishes across 6 cities) because the official Twiggy Genie v1 ZIP was not attached.{' '}
              <button
                type="button"
                onClick={() => setActiveTab('dataset')}
                className="font-semibold underline hover:text-[#7C2D12]"
              >
                Import official ZIP
              </button>
            </span>
            <button
              type="button"
              onClick={() => setSampleBannerDismissed(true)}
              aria-label="Dismiss notice"
              className="p-0.5 hover:text-[#7C2D12] shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {activeTab === 'genie' && (
          <GenieWorkspace
            messages={messages}
            isSending={isSending}
            onSendMessage={handleSendMessage}
            onResetChat={() => setMessages([])}
            cart={cart}
            onUpdateQty={handleUpdateQty}
            onRemoveItem={handleRemoveItem}
            onClearCart={handleClearCart}
            onPlaceOrder={handlePlaceOrder}
            onInspectDish={setInspectedDish}
            onQuickAddDish={(d) => handleAddToCart(d, 1)}
            onOpenRestaurant={handleOpenRestaurant}
            cities={cities}
          />
        )}

        {activeTab === 'restaurants' && (
          <RestaurantsView
            cities={cities}
            initialRestaurantId={initialRestaurantId}
            onClearInitialRestaurant={() => setInitialRestaurantId(null)}
            onInspectDish={setInspectedDish}
            onQuickAddDish={(d) => handleAddToCart(d, 1)}
          />
        )}

        {activeTab === 'orders' && (
          <OrdersView
            orders={orders}
            loading={ordersLoading}
            onCancelOrder={handleCancelOrder}
            onAdvanceOrderStatus={handleAdvanceOrderStatus}
            onGoExplore={() => setActiveTab('restaurants')}
          />
        )}

        {activeTab === 'dataset' && (
          <DatasetAndApiView
            dataset={dataset}
            onDatasetUpdated={(info) => setDataset(info)}
            onRunIntentInGenie={handleRunIntentInGenie}
            userId={userId}
            onCartChanged={fetchCart}
          />
        )}
      </main>

      {/* Slide-over Cart Drawer */}
      {cartDrawerOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 flex justify-end"
          onClick={() => setCartDrawerOpen(false)}
        >
          <div
            className="w-full max-w-sm bg-white h-full flex flex-col shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[#E7E5E4] flex items-center justify-between">
              <span className="font-display font-semibold text-base text-[#1C1917]">Your Order</span>
              <button
                type="button"
                onClick={() => setCartDrawerOpen(false)}
                aria-label="Close cart drawer"
                className="p-1.5 text-[#57534E] hover:text-[#1C1917]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-hidden p-3">
              <LiveCartPanel
                cart={cart}
                onUpdateQty={handleUpdateQty}
                onRemoveItem={handleRemoveItem}
                onClearCart={handleClearCart}
                onPlaceOrder={handlePlaceOrder}
              />
            </div>
          </div>
        </div>
      )}

      {/* Dish Detail / Allergens Modal */}
      <DishDetailModal
        dish={inspectedDish}
        onClose={() => setInspectedDish(null)}
        onAddToCart={(d, qty, notes) => handleAddToCart(d, qty, notes)}
      />

      {/* Toast Feedback */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg text-sm font-medium border shadow-sm transition-opacity ${
            toast.type === 'error'
              ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
              : 'bg-[#1C1917] border-[#1C1917] text-white'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
