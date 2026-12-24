import { useState } from 'react';
import { AlertTriangle, Clock, Flame, Minus, Plus, X } from 'lucide-react';
import type { Dish } from '../shared/types';
import { formatInr, pickDishImage } from '../utils/format';
import { DishVisual } from './DishVisual';

interface DishDetailModalProps {
  dish: Dish | null;
  onClose: () => void;
  onAddToCart: (dish: Dish, quantity: number, notes: string) => Promise<void>;
}

export function DishDetailModal({ dish, onClose, onAddToCart }: DishDetailModalProps) {
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  if (!dish) return null;

  const handleAdd = async () => {
    setBusy(true);
    try {
      await onAddToCart(dish, quantity, notes.trim());
      setQuantity(1);
      setNotes('');
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="dish-modal-title"
    >
      <div
        className="w-full max-w-xl bg-white rounded-xl border border-[#E7E5E4] overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative aspect-[16/9] bg-[#F5F5F4] shrink-0">
          <DishVisual src={pickDishImage(dish)} alt={dish.name} />
          <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dish details"
            className="absolute top-3 right-3 w-9 h-9 rounded-full bg-white/95 text-[#1C1917] flex items-center justify-center hover:bg-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
          <div className="absolute bottom-3 left-4 right-4 text-white">
            <div className="text-xs font-mono opacity-90">{dish.id} · {dish.restaurantName || dish.restaurantId}</div>
            <h2 id="dish-modal-title" className="font-display text-2xl font-semibold leading-tight mt-0.5">
              {dish.name}
            </h2>
          </div>
        </div>

        <div className="p-6 overflow-y-auto thin-scroll space-y-5">
          {/* Unboxed metadata row */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-[#57534E]">
            <span className={`font-medium ${dish.isVeg ? 'text-[#15803D]' : 'text-[#B91C1C]'}`}>
              {dish.isVeg ? 'Vegetarian' : 'Non-Vegetarian'}
            </span>
            {dish.isJain && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-[#A16207]">Jain</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <Flame className="w-3.5 h-3.5 text-[#C2410C]" />
              {dish.spiceLevel}
            </span>
            {dish.prepTimeMins !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Clock className="w-3.5 h-3.5" />
                  {dish.prepTimeMins} min
                </span>
              </>
            )}
            {dish.calories !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{dish.calories} kcal</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className={dish.isAvailable ? 'text-[#15803D] font-medium' : 'text-[#B91C1C] font-medium'}>
              {dish.isAvailable ? 'Available' : 'Currently unavailable'}
            </span>
          </div>

          {dish.description && (
            <p className="text-[15px] leading-relaxed text-[#44403C]">{dish.description}</p>
          )}

          <div className="border-t border-[#E7E5E4] pt-4 space-y-3">
            <div>
              <h3 className="text-xs font-semibold text-[#57534E] mb-1">Ingredients</h3>
              <p className="text-sm text-[#1C1917] leading-relaxed">
                {dish.ingredients.length > 0
                  ? dish.ingredients.join(', ')
                  : 'Not specified in dataset.'}
              </p>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-[#57534E] mb-1">Allergens</h3>
              {dish.allergens.length > 0 ? (
                <div className="flex items-start gap-2 text-sm text-[#9A3412] bg-[#FFF7ED] border border-[#FED7AA] rounded-lg px-3 py-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>Contains: {dish.allergens.join(', ')}</span>
                </div>
              ) : (
                <p className="text-sm text-[#15803D]">No major allergens listed.</p>
              )}
            </div>
          </div>

          {dish.isAvailable && (
            <div className="border-t border-[#E7E5E4] pt-4">
              <label htmlFor="dish-special-notes" className="block text-xs font-semibold text-[#57534E] mb-1.5">
                Special instructions (optional)
              </label>
              <input
                id="dish-special-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g., Less oil, extra chutney, mild spice"
                className="w-full px-3 py-2 text-sm bg-[#FAFAF9] border border-[#D6D3D1] rounded-lg text-[#1C1917] placeholder:text-[#A8A29E]"
              />
            </div>
          )}
        </div>

        <div className="px-6 py-4 bg-[#FAFAF9] border-t border-[#E7E5E4] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <span className="font-mono text-lg font-medium text-[#1C1917] tabular-nums">
              {formatInr(dish.price * quantity)}
            </span>
            {dish.isAvailable && (
              <div className="inline-flex items-center border border-[#D6D3D1] rounded-lg bg-white">
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  aria-label="Decrease quantity"
                  className="p-2 text-[#57534E] hover:text-[#1C1917]"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-8 text-center font-mono text-sm tabular-nums">{quantity}</span>
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.min(20, q + 1))}
                  aria-label="Increase quantity"
                  className="p-2 text-[#57534E] hover:text-[#1C1917]"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={!dish.isAvailable || busy}
            onClick={handleAdd}
            className="px-5 py-2.5 text-sm font-medium text-white bg-[#C2410C] hover:bg-[#9A3412] disabled:bg-[#A8A29E] disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap"
          >
            {!dish.isAvailable ? 'Unavailable' : busy ? 'Adding…' : 'Add to Cart'}
          </button>
        </div>
      </div>
    </div>
  );
}
