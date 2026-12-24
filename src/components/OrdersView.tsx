import { CheckCircle2, Package, XCircle } from 'lucide-react';
import type { Order, OrderStatus } from '../shared/types';
import { formatInr } from '../utils/format';

interface OrdersViewProps {
  orders: Order[];
  loading: boolean;
  onCancelOrder: (orderId: string) => Promise<void>;
  onAdvanceOrderStatus: (orderId: string, status: OrderStatus) => Promise<void>;
  onGoExplore: () => void;
}

const NEXT_STATUS: Partial<Record<OrderStatus, OrderStatus>> = {
  CONFIRMED: 'PREPARING',
  PREPARING: 'OUT_FOR_DELIVERY',
  OUT_FOR_DELIVERY: 'DELIVERED',
};

const STATUS_LABEL: Record<OrderStatus, string> = {
  CONFIRMED: 'Confirmed',
  PREPARING: 'Preparing',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

const STATUS_COLOR: Record<OrderStatus, string> = {
  CONFIRMED: 'text-[#1D4ED8]',
  PREPARING: 'text-[#A16207]',
  OUT_FOR_DELIVERY: 'text-[#C2410C]',
  DELIVERED: 'text-[#15803D]',
  CANCELLED: 'text-[#B91C1C]',
};

export function OrdersView({
  orders,
  loading,
  onCancelOrder,
  onAdvanceOrderStatus,
  onGoExplore,
}: OrdersViewProps) {
  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="font-display text-3xl font-semibold text-[#1C1917] tracking-tight">Orders</h1>
        <p className="text-sm text-[#57534E] mt-1">
          Persisted order history with receipt breakdowns and status tracking.
        </p>
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-[#57534E]">Loading orders…</div>
      ) : orders.length === 0 ? (
        <div className="bg-white border border-[#E7E5E4] rounded-xl py-14 px-6 text-center">
          <div className="w-11 h-11 rounded-full bg-[#F5F5F4] text-[#78716C] flex items-center justify-center mx-auto mb-3">
            <Package className="w-5 h-5" />
          </div>
          <h2 className="text-base font-medium text-[#1C1917]">No orders placed yet</h2>
          <p className="text-sm text-[#57534E] mt-1">
            Add dishes to your live cart via Genie or the menu browser to place your first order.
          </p>
          <button
            type="button"
            onClick={onGoExplore}
            className="mt-4 px-4 py-2 text-sm font-medium text-white bg-[#C2410C] hover:bg-[#9A3412] rounded-lg transition-colors"
          >
            Browse Restaurants
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const nextStatus = NEXT_STATUS[order.status];
            return (
              <article
                key={order.id}
                className="bg-white border border-[#E7E5E4] rounded-xl p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="font-mono text-xs text-[#78716C]">
                      {order.id} · {new Date(order.createdAt).toLocaleString()}
                    </div>
                    <h2 className="font-display text-lg font-semibold text-[#1C1917] mt-0.5">
                      {order.restaurantName || 'Twiggy Order'}
                    </h2>
                    <div className="text-xs text-[#57534E] mt-0.5">
                      {order.deliveryAddress} · {order.paymentMethod}
                    </div>
                  </div>
                  <div className={`inline-flex items-center gap-1.5 text-sm font-medium ${STATUS_COLOR[order.status]}`}>
                    {order.status === 'CANCELLED' ? (
                      <XCircle className="w-4 h-4" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4" />
                    )}
                    <span>{STATUS_LABEL[order.status]}</span>
                  </div>
                </div>

                <div className="border-t border-[#F5F5F4] pt-3 space-y-1.5">
                  {order.items.map((item) => (
                    <div key={`${order.id}-${item.dishId}`} className="flex justify-between text-sm">
                      <span className="text-[#44403C]">
                        <span className="font-mono text-xs text-[#78716C] mr-1.5">{item.quantity}×</span>
                        {item.dishName}
                        <span className="text-xs text-[#78716C] ml-1.5 font-mono">({item.dishId})</span>
                      </span>
                      <span className="font-mono tabular-nums text-[#1C1917]">
                        {formatInr(item.lineTotal)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="border-t border-[#E7E5E4] pt-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-[#57534E] font-mono tabular-nums">
                    Subtotal {formatInr(order.subtotal)} · Delivery {order.deliveryFee === 0 ? 'Free' : formatInr(order.deliveryFee)} · Tax {formatInr(order.tax)} ·{' '}
                    <span className="font-semibold text-[#1C1917] text-sm">
                      Total {formatInr(order.total)}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {nextStatus && (
                      <button
                        type="button"
                        onClick={() => onAdvanceOrderStatus(order.id, nextStatus)}
                        className="px-3 py-1.5 text-xs font-medium text-[#1C1917] bg-[#F5F5F4] hover:bg-[#E7E5E4] rounded-lg transition-colors whitespace-nowrap"
                      >
                        Mark {STATUS_LABEL[nextStatus]}
                      </button>
                    )}
                    {order.status !== 'DELIVERED' && order.status !== 'CANCELLED' && (
                      <button
                        type="button"
                        onClick={() => onCancelOrder(order.id)}
                        className="px-3 py-1.5 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2] border border-[#FECACA] rounded-lg transition-colors whitespace-nowrap"
                      >
                        Cancel Order
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
