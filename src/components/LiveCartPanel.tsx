import { useState } from 'react';
import { Minus, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import type { Cart } from '../shared/types';
import { formatInr } from '../utils/format';

interface LiveCartPanelProps {
  cart: Cart | null;
  onUpdateQty: (dishId: string, quantity: number) => Promise<void>;
  onRemoveItem: (dishId: string) => Promise<void>;
  onClearCart: () => Promise<void>;
  onPlaceOrder: (payload: {
    deliveryAddress: string;
    paymentMethod: string;
    notes: string;
  }) => Promise<boolean>;
  compact?: boolean;
}

export function LiveCartPanel({
  cart,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onPlaceOrder,
  compact = false,
}: LiveCartPanelProps) {
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [address, setAddress] = useState('');
  const [payment, setPayment] = useState('UPI');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const items = cart?.items ?? [];
  const freeDeliveryRemaining = Math.max(0, 499 - (cart?.subtotal ?? 0));

  const handleCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!address.trim()) {
      setFormError('Enter a delivery address to place your order.');
      return;
    }
    setSubmitting(true);
    try {
      const ok = await onPlaceOrder({
        deliveryAddress: address.trim(),
        paymentMethod: payment,
        notes: notes.trim(),
      });
      if (ok) {
        setCheckoutOpen(false);
        setAddress('');
        setNotes('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-white border border-[#E7E5E4] rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-[#E7E5E4] flex items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#1C1917] leading-tight">Live Cart</h2>
          <p className="text-xs text-[#57534E] mt-0.5 truncate max-w-[200px]">
            {cart?.restaurantName ? cart.restaurantName : 'Ready to order'}
          </p>
        </div>
        {items.length > 0 && (
          <button
            type="button"
            onClick={onClearCart}
            className="text-xs font-medium text-[#57534E] hover:text-[#B91C1C] transition-colors whitespace-nowrap"
          >
            Clear cart
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center px-6 py-12 text-center">
          <div className="w-11 h-11 rounded-full bg-[#F5F5F4] flex items-center justify-center text-[#78716C] mb-3">
            <ShoppingBag className="w-5 h-5" />
          </div>
          <p className="text-sm font-medium text-[#1C1917]">Your cart is empty</p>
          <p className="text-xs text-[#57534E] mt-1 max-w-[220px]">
            Ask Genie to find dishes and add them directly, or browse Restaurants to build an order.
          </p>
        </div>
      ) : (
        <>
          <div className={`flex-1 overflow-y-auto thin-scroll divide-y divide-[#F5F5F4] ${compact ? 'max-h-[340px]' : ''}`}>
            {items.map((item) => (
              <div key={item.dishId} className="px-5 py-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#1C1917] leading-snug">
                      {item.dishName}
                    </div>
                    <div className="text-[12px] text-[#57534E] mt-0.5 font-mono tabular-nums">
                      {item.dishId} · {item.isVeg ? 'Veg' : 'Non-Veg'}
                      {item.isJain ? ' · Jain' : ''} · {formatInr(item.unitPrice)}
                    </div>
                    {item.specialInstructions && (
                      <div className="text-[11px] text-[#78716C] mt-1 italic">
                        Note: {item.specialInstructions}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveItem(item.dishId)}
                    aria-label={`Remove ${item.dishName}`}
                    className="p-1 text-[#A8A29E] hover:text-[#B91C1C] transition-colors shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center justify-between mt-2.5">
                  <div className="inline-flex items-center border border-[#E7E5E4] rounded-md bg-[#FAFAF9]">
                    <button
                      type="button"
                      onClick={() => onUpdateQty(item.dishId, item.quantity - 1)}
                      aria-label={`Decrease quantity of ${item.dishName}`}
                      className="p-1.5 text-[#57534E] hover:text-[#1C1917]"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="w-7 text-center font-mono text-xs tabular-nums">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => onUpdateQty(item.dishId, item.quantity + 1)}
                      aria-label={`Increase quantity of ${item.dishName}`}
                      className="p-1.5 text-[#57534E] hover:text-[#1C1917]"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                  <span className="font-mono text-sm font-medium text-[#1C1917] tabular-nums">
                    {formatInr(item.lineTotal)}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="px-5 py-4 border-t border-[#E7E5E4] bg-[#FAFAF9] space-y-3">
            {freeDeliveryRemaining > 0 ? (
              <p className="text-xs text-[#57534E]">
                Add <span className="font-mono tabular-nums font-medium text-[#1C1917]">{formatInr(freeDeliveryRemaining)}</span> more for free delivery.
              </p>
            ) : (
              <p className="text-xs font-medium text-[#15803D]">
                Free delivery unlocked on this order.
              </p>
            )}

            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between text-[#57534E]">
                <dt>Subtotal</dt>
                <dd className="font-mono tabular-nums text-[#1C1917]">{formatInr(cart?.subtotal)}</dd>
              </div>
              <div className="flex justify-between text-[#57534E]">
                <dt>Delivery fee</dt>
                <dd className="font-mono tabular-nums text-[#1C1917]">
                  {cart?.deliveryFee === 0 ? 'Free' : formatInr(cart?.deliveryFee)}
                </dd>
              </div>
              <div className="flex justify-between text-[#57534E]">
                <dt>GST (5%)</dt>
                <dd className="font-mono tabular-nums text-[#1C1917]">{formatInr(cart?.tax)}</dd>
              </div>
              <div className="flex justify-between pt-2 border-t border-[#E7E5E4] font-semibold text-[#1C1917]">
                <dt>Total</dt>
                <dd className="font-mono tabular-nums">{formatInr(cart?.total)}</dd>
              </div>
            </dl>

            {!checkoutOpen ? (
              <button
                type="button"
                onClick={() => setCheckoutOpen(true)}
                className="w-full py-2.5 px-4 text-sm font-medium text-white bg-[#C2410C] hover:bg-[#9A3412] rounded-lg transition-colors"
              >
                Proceed to Checkout
              </button>
            ) : (
              <form onSubmit={handleCheckoutSubmit} className="space-y-2.5 pt-2 border-t border-[#E7E5E4]">
                <div>
                  <label htmlFor="checkout-address" className="block text-xs font-medium text-[#57534E] mb-1">
                    Delivery address
                  </label>
                  <input
                    id="checkout-address"
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Flat, street, locality, city"
                    className="w-full px-3 py-2 text-sm bg-white border border-[#D6D3D1] rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="checkout-payment" className="block text-xs font-medium text-[#57534E] mb-1">
                      Payment
                    </label>
                    <select
                      id="checkout-payment"
                      value={payment}
                      onChange={(e) => setPayment(e.target.value)}
                      className="w-full px-2.5 py-2 text-sm bg-white border border-[#D6D3D1] rounded-lg"
                    >
                      <option value="UPI">UPI</option>
                      <option value="Card">Card</option>
                      <option value="Cash on Delivery">Cash on Delivery</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="checkout-notes" className="block text-xs font-medium text-[#57534E] mb-1">
                      Notes
                    </label>
                    <input
                      id="checkout-notes"
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Leave at door"
                      className="w-full px-2.5 py-2 text-sm bg-white border border-[#D6D3D1] rounded-lg"
                    />
                  </div>
                </div>
                {formError && <p className="text-xs text-[#B91C1C]">{formError}</p>}
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setCheckoutOpen(false)}
                    className="px-3 py-2 text-sm font-medium text-[#57534E] hover:text-[#1C1917] border border-[#D6D3D1] rounded-lg bg-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex-1 py-2 px-4 text-sm font-medium text-white bg-[#C2410C] hover:bg-[#9A3412] disabled:bg-[#A8A29E] rounded-lg transition-colors"
                  >
                    {submitting ? 'Placing order…' : `Place Order · ${formatInr(cart?.total)}`}
                  </button>
                </div>
              </form>
            )}
          </div>
        </>
      )}
    </div>
  );
}
