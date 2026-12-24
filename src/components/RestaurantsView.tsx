import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Clock, MapPin, Plus, Search, Star } from 'lucide-react';
import type { Dish, RestaurantWithStatus } from '../shared/types';
import { formatInr, pickDishImage, pickRestaurantImage } from '../utils/format';
import { DishVisual } from './DishVisual';

interface RestaurantsViewProps {
  cities: string[];
  initialRestaurantId: string | null;
  onClearInitialRestaurant: () => void;
  onInspectDish: (dish: Dish) => void;
  onQuickAddDish: (dish: Dish) => Promise<void>;
}

const ALLERGEN_OPTIONS = ['nuts', 'dairy', 'gluten', 'peanuts', 'shellfish', 'soy', 'sesame', 'egg', 'fish', 'mustard'];

export function RestaurantsView({
  cities,
  initialRestaurantId,
  onClearInitialRestaurant,
  onInspectDish,
  onQuickAddDish,
}: RestaurantsViewProps) {
  const [mode, setMode] = useState<'restaurants' | 'dishes'>('restaurants');

  // Restaurant filters
  const [rQuery, setRQuery] = useState('');
  const [rCity, setRCity] = useState('all');
  const [rOpenOnly, setROpenOnly] = useState(false);
  const [rPureVeg, setRPureVeg] = useState(false);
  const [rJain, setRJain] = useState(false);
  const [restaurants, setRestaurants] = useState<RestaurantWithStatus[]>([]);
  const [rTotal, setRTotal] = useState(0);
  const [rLoading, setRLoading] = useState(true);

  // Selected restaurant detail view
  const [selectedRest, setSelectedRest] = useState<(RestaurantWithStatus & { menu: Dish[]; categories: string[] }) | null>(null);
  const [menuLoading, setMenuLoading] = useState(false);

  // Dish filters
  const [dQuery, setDQuery] = useState('');
  const [dCity, setDCity] = useState('all');
  const [dDiet, setDDiet] = useState<'all' | 'veg' | 'nonveg'>('all');
  const [dJain, setDJain] = useState(false);
  const [dSpice, setDSpice] = useState('all');
  const [dMaxPrice, setDMaxPrice] = useState('');
  const [dAvailableOnly, setDAvailableOnly] = useState(false);
  const [dExcludeAllergens, setDExcludeAllergens] = useState<string[]>([]);
  const [dIngredient, setDIngredient] = useState('');
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [dTotal, setDTotal] = useState(0);
  const [spiceLevels, setSpiceLevels] = useState<string[]>(['None', 'Mild', 'Medium', 'Hot', 'Extra Hot']);
  const [dLoading, setDLoading] = useState(false);

  const loadRestaurants = useCallback(async () => {
    setRLoading(true);
    try {
      const qs = new URLSearchParams();
      if (rQuery.trim()) qs.set('q', rQuery.trim());
      if (rCity !== 'all') qs.set('city', rCity);
      if (rOpenOnly) qs.set('open_now', 'true');
      if (rPureVeg) qs.set('pure_veg', 'true');
      if (rJain) qs.set('jain_only', 'true');
      qs.set('limit', '120');

      const res = await fetch(`/api/v1/restaurants?${qs.toString()}`);
      const data = (await res.json()) as { restaurants: RestaurantWithStatus[]; total: number };
      setRestaurants(data.restaurants ?? []);
      setRTotal(data.total ?? 0);
    } finally {
      setRLoading(false);
    }
  }, [rQuery, rCity, rOpenOnly, rPureVeg, rJain]);

  const loadDishes = useCallback(async () => {
    setDLoading(true);
    try {
      const qs = new URLSearchParams();
      if (dQuery.trim()) qs.set('q', dQuery.trim());
      if (dCity !== 'all') qs.set('city', dCity);
      if (dDiet === 'veg') qs.set('is_veg', 'true');
      if (dDiet === 'nonveg') qs.set('is_veg', 'false');
      if (dJain) qs.set('is_jain', 'true');
      if (dSpice !== 'all') qs.set('spice_level', dSpice);
      if (dMaxPrice.trim()) qs.set('max_price', dMaxPrice.trim());
      if (dAvailableOnly) qs.set('available', 'true');
      if (dExcludeAllergens.length > 0) qs.set('exclude_allergens', dExcludeAllergens.join(','));
      if (dIngredient.trim()) qs.set('ingredient', dIngredient.trim());
      qs.set('limit', '80');

      const res = await fetch(`/api/v1/dishes?${qs.toString()}`);
      const data = (await res.json()) as {
        dishes: Dish[];
        total: number;
        facets?: { spiceLevels?: string[] };
      };
      setDishes(data.dishes ?? []);
      setDTotal(data.total ?? 0);
      if (data.facets?.spiceLevels && data.facets.spiceLevels.length > 0) {
        setSpiceLevels(data.facets.spiceLevels);
      }
    } finally {
      setDLoading(false);
    }
  }, [dQuery, dCity, dDiet, dJain, dSpice, dMaxPrice, dAvailableOnly, dExcludeAllergens, dIngredient]);

  const openRestaurant = useCallback(async (id: string) => {
    setMenuLoading(true);
    setMode('restaurants');
    try {
      const res = await fetch(`/api/v1/restaurants/${encodeURIComponent(id)}`);
      if (res.ok) {
        const data = await res.json();
        setSelectedRest(data);
      }
    } finally {
      setMenuLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialRestaurantId) {
      openRestaurant(initialRestaurantId);
      onClearInitialRestaurant();
    }
  }, [initialRestaurantId, openRestaurant, onClearInitialRestaurant]);

  useEffect(() => {
    if (mode === 'restaurants') {
      loadRestaurants();
    } else {
      loadDishes();
    }
  }, [mode, loadRestaurants, loadDishes]);

  const toggleAllergen = (a: string) => {
    setDExcludeAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
    );
  };

  if (selectedRest) {
    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => setSelectedRest(null)}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#57534E] hover:text-[#1C1917]"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to restaurants
        </button>

        <div className="bg-white border border-[#E7E5E4] rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-[320px_1fr] items-stretch">
          <div className="aspect-[4/3] md:aspect-auto md:h-full bg-[#F5F5F4]">
            <DishVisual
              src={pickRestaurantImage(selectedRest.cuisine, selectedRest.hasJainOptions)}
              alt={selectedRest.name}
            />
          </div>
          <div className="p-6 flex flex-col justify-between gap-4">
            <div>
              <div className="font-mono text-xs text-[#78716C]">{selectedRest.id} · {selectedRest.city}</div>
              <h1 className="font-display text-3xl font-semibold text-[#1C1917] mt-1">{selectedRest.name}</h1>
              {selectedRest.description && (
                <p className="text-sm text-[#57534E] mt-2 max-w-2xl leading-relaxed">
                  {selectedRest.description}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-[#57534E] mt-4">
                <span>{selectedRest.cuisine.join(', ')}</span>
                <span aria-hidden="true">·</span>
                <span className={selectedRest.isOpenNow ? 'text-[#15803D] font-medium' : 'text-[#B91C1C] font-medium'}>
                  {selectedRest.openStatusReason}
                </span>
                {selectedRest.rating !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 tabular-nums text-[#1C1917] font-medium">
                      <Star className="w-3.5 h-3.5 fill-[#C2410C] text-[#C2410C]" />
                      {selectedRest.rating.toFixed(1)}
                    </span>
                  </>
                )}
                {selectedRest.isPureVeg && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#15803D] font-medium">Pure Veg</span>
                  </>
                )}
                {selectedRest.hasJainOptions && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#A16207] font-medium">Jain Options</span>
                  </>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-[#57534E] border-t border-[#F5F5F4] pt-3">
              {selectedRest.address && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5" />
                  {selectedRest.address}
                </span>
              )}
              {selectedRest.deliveryTimeMins !== null && (
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Clock className="w-3.5 h-3.5" />
                  {selectedRest.deliveryTimeMins} mins avg delivery
                </span>
              )}
              {selectedRest.priceForTwo !== null && (
                <span className="tabular-nums font-mono">
                  {formatInr(selectedRest.priceForTwo)} for two
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <h2 className="font-display text-xl font-semibold text-[#1C1917]">
            Menu ({selectedRest.menu.length} dishes)
          </h2>
          {menuLoading ? (
            <div className="py-12 text-center text-sm text-[#57534E]">Loading menu…</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {selectedRest.menu.map((dish) => (
                <article
                  key={dish.id}
                  className="bg-white border border-[#E7E5E4] rounded-xl overflow-hidden flex flex-col"
                >
                  <button
                    type="button"
                    onClick={() => onInspectDish(dish)}
                    className="aspect-[4/3] bg-[#F5F5F4] overflow-hidden"
                  >
                    <DishVisual src={pickDishImage(dish)} alt={dish.name} />
                  </button>
                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div>
                      <div className="text-xs text-[#57534E]">
                        <span className="font-mono">{dish.id}</span> ·{' '}
                        <span className={dish.isVeg ? 'text-[#15803D] font-medium' : 'text-[#B91C1C] font-medium'}>
                          {dish.isVeg ? 'Veg' : 'Non-Veg'}
                        </span>
                        {dish.isJain ? ' · Jain' : ''} · {dish.spiceLevel}
                      </div>
                      <button
                        type="button"
                        onClick={() => onInspectDish(dish)}
                        className="text-left font-medium text-[16px] text-[#1C1917] hover:text-[#C2410C] mt-1 leading-snug"
                      >
                        {dish.name}
                      </button>
                      {dish.description && (
                        <p className="text-xs text-[#57534E] mt-1 line-clamp-2 leading-relaxed">
                          {dish.description}
                        </p>
                      )}
                      {dish.allergens.length > 0 && (
                        <p className="text-[11px] text-[#9A3412] mt-1.5">
                          Allergens: {dish.allergens.join(', ')}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#F5F5F4]">
                      <span className="font-mono text-[15px] font-medium text-[#1C1917] tabular-nums">
                        {formatInr(dish.price)}
                      </span>
                      <button
                        type="button"
                        disabled={!dish.isAvailable}
                        onClick={() => onQuickAddDish(dish)}
                        className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-medium text-white bg-[#C2410C] hover:bg-[#9A3412] disabled:bg-[#A8A29E] disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap"
                      >
                        {dish.isAvailable ? (
                          <>
                            <Plus className="w-3.5 h-3.5" /> Add
                          </>
                        ) : (
                          'Unavailable'
                        )}
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#1C1917] tracking-tight">
            Explore Restaurants & Menus
          </h1>
          <p className="text-sm text-[#57534E] mt-1">
            Query the live Twiggy Commerce API across city, opening hours, Jain options, spice level, price, ingredients, and allergens.
          </p>
        </div>

        {/* Segmented control */}
        <div className="inline-flex p-1 bg-[#F5F5F4] border border-[#E7E5E4] rounded-lg self-start">
          <button
            type="button"
            onClick={() => setMode('restaurants')}
            className={`px-4 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
              mode === 'restaurants' ? 'bg-white text-[#1C1917] shadow-sm' : 'text-[#57534E] hover:text-[#1C1917]'
            }`}
          >
            Restaurants
          </button>
          <button
            type="button"
            onClick={() => setMode('dishes')}
            className={`px-4 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
              mode === 'dishes' ? 'bg-white text-[#1C1917] shadow-sm' : 'text-[#57534E] hover:text-[#1C1917]'
            }`}
          >
            Search Dishes
          </button>
        </div>
      </div>

      {mode === 'restaurants' ? (
        <>
          <div className="bg-white border border-[#E7E5E4] rounded-xl p-4 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-[#78716C] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={rQuery}
                onChange={(e) => setRQuery(e.target.value)}
                placeholder="Search restaurants, locality, or cuisine…"
                className="w-full pl-9 pr-3 py-2 text-sm bg-[#FAFAF9] border border-[#D6D3D1] rounded-lg"
              />
            </div>

            <select
              value={rCity}
              onChange={(e) => setRCity(e.target.value)}
              aria-label="Filter by city"
              className="px-3 py-2 text-sm bg-[#FAFAF9] border border-[#D6D3D1] rounded-lg"
            >
              <option value="all">All cities</option>
              {cities.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setROpenOnly((v) => !v)}
              className={`px-3 py-2 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap ${
                rOpenOnly
                  ? 'bg-[#1C1917] text-white border-[#1C1917]'
                  : 'bg-white text-[#44403C] border-[#D6D3D1] hover:bg-[#F5F5F4]'
              }`}
            >
              Open now
            </button>
            <button
              type="button"
              onClick={() => setRPureVeg((v) => !v)}
              className={`px-3 py-2 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap ${
                rPureVeg
                  ? 'bg-[#15803D] text-white border-[#15803D]'
                  : 'bg-white text-[#44403C] border-[#D6D3D1] hover:bg-[#F5F5F4]'
              }`}
            >
              Pure Veg
            </button>
            <button
              type="button"
              onClick={() => setRJain((v) => !v)}
              className={`px-3 py-2 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap ${
                rJain
                  ? 'bg-[#A16207] text-white border-[#A16207]'
                  : 'bg-white text-[#44403C] border-[#D6D3D1] hover:bg-[#F5F5F4]'
              }`}
            >
              Jain Options
            </button>
          </div>

          <div className="text-xs text-[#57534E] font-mono tabular-nums">
            Showing {restaurants.length} of {rTotal} restaurant(s)
          </div>

          {rLoading ? (
            <div className="py-12 text-center text-sm text-[#57534E]">Loading restaurants…</div>
          ) : restaurants.length === 0 ? (
            <div className="py-12 text-center bg-white border border-[#E7E5E4] rounded-xl">
              <p className="text-sm font-medium text-[#1C1917]">No matching restaurants found.</p>
              <button
                type="button"
                onClick={() => {
                  setRQuery('');
                  setRCity('all');
                  setROpenOnly(false);
                  setRPureVeg(false);
                  setRJain(false);
                }}
                className="mt-2 text-xs font-medium text-[#C2410C] hover:underline"
              >
                Reset filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {restaurants.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => openRestaurant(r.id)}
                  className="text-left bg-white border border-[#E7E5E4] rounded-xl overflow-hidden hover:border-[#A8A29E] transition-colors flex flex-col"
                >
                  <div className="aspect-[4/3] bg-[#F5F5F4] w-full overflow-hidden">
                    <DishVisual src={pickRestaurantImage(r.cuisine, r.hasJainOptions)} alt={r.name} />
                  </div>
                  <div className="p-4 flex-1 flex flex-col justify-between gap-2">
                    <div>
                      <div className="flex items-baseline justify-between gap-2 text-xs text-[#57534E]">
                        <span className="truncate">{r.city}{r.locality ? ` · ${r.locality}` : ''}</span>
                        <span className="font-mono shrink-0">{r.id}</span>
                      </div>
                      <h2 className="font-display text-lg font-semibold text-[#1C1917] mt-1 leading-snug">
                        {r.name}
                      </h2>
                      <p className="text-xs text-[#57534E] mt-1 truncate">
                        {r.cuisine.join(', ')}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#F5F5F4] text-xs">
                      <span className={r.isOpenNow ? 'text-[#15803D] font-medium' : 'text-[#B91C1C] font-medium'}>
                        {r.isOpenNow ? 'Open' : 'Closed'}
                      </span>
                      <span className="text-[#57534E] font-mono tabular-nums">
                        {r.rating !== null ? `★ ${r.rating.toFixed(1)} · ` : ''}
                        {r.dishCount} dishes
                        {r.priceForTwo !== null ? ` · ${formatInr(r.priceForTwo)} for 2` : ''}
                      </span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="bg-white border border-[#E7E5E4] rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-[#78716C] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={dQuery}
                  onChange={(e) => setDQuery(e.target.value)}
                  placeholder="Search dish name, category, or restaurant…"
                  className="w-full pl-9 pr-3 py-2 text-sm bg-[#FAFAF9] border border-[#D6D3D1] rounded-lg"
                />
              </div>

              <select
                value={dCity}
                onChange={(e) => setDCity(e.target.value)}
                aria-label="Filter dishes by city"
                className="px-3 py-2 text-sm bg-[#FAFAF9] border border-[#D6D3D1] rounded-lg"
              >
                <option value="all">All cities</option>
                {cities.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <select
                value={dSpice}
                onChange={(e) => setDSpice(e.target.value)}
                aria-label="Filter dishes by spice level"
                className="px-3 py-2 text-sm bg-[#FAFAF9] border border-[#D6D3D1] rounded-lg"
              >
                <option value="all">Any spice</option>
                {spiceLevels.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              <input
                type="number"
                value={dMaxPrice}
                onChange={(e) => setDMaxPrice(e.target.value)}
                placeholder="Max price (₹)"
                min={0}
                className="w-32 px-3 py-2 text-sm bg-[#FAFAF9] border border-[#D6D3D1] rounded-lg font-mono tabular-nums"
              />

              <input
                type="text"
                value={dIngredient}
                onChange={(e) => setDIngredient(e.target.value)}
                placeholder="Has ingredient…"
                className="w-36 px-3 py-2 text-sm bg-[#FAFAF9] border border-[#D6D3D1] rounded-lg"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex p-0.5 bg-[#F5F5F4] rounded-md border border-[#E7E5E4]">
                {(['all', 'veg', 'nonveg'] as const).map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setDDiet(val)}
                    className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                      dDiet === val ? 'bg-white text-[#1C1917] shadow-sm' : 'text-[#57534E]'
                    }`}
                  >
                    {val === 'all' ? 'All' : val === 'veg' ? 'Veg' : 'Non-Veg'}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setDJain((v) => !v)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                  dJain ? 'bg-[#A16207] text-white border-[#A16207]' : 'bg-white text-[#44403C] border-[#D6D3D1]'
                }`}
              >
                Jain only
              </button>
              <button
                type="button"
                onClick={() => setDAvailableOnly((v) => !v)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                  dAvailableOnly ? 'bg-[#15803D] text-white border-[#15803D]' : 'bg-white text-[#44403C] border-[#D6D3D1]'
                }`}
              >
                Available only
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#F5F5F4]">
              <span className="text-xs font-medium text-[#57534E] mr-1">Exclude allergens:</span>
              {ALLERGEN_OPTIONS.map((a) => {
                const active = dExcludeAllergens.includes(a);
                return (
                  <button
                    key={a}
                    type="button"
                    onClick={() => toggleAllergen(a)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors capitalize ${
                      active
                        ? 'bg-[#9A3412] text-white border-[#9A3412]'
                        : 'bg-[#FAFAF9] text-[#57534E] border-[#E7E5E4] hover:border-[#A8A29E]'
                    }`}
                  >
                    No {a}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="text-xs text-[#57534E] font-mono tabular-nums">
            Showing {dishes.length} of {dTotal} dish(es)
          </div>

          {dLoading ? (
            <div className="py-12 text-center text-sm text-[#57534E]">Searching dishes…</div>
          ) : dishes.length === 0 ? (
            <div className="py-12 text-center bg-white border border-[#E7E5E4] rounded-xl text-sm text-[#57534E]">
              No dishes match those filters. Try relaxing price or allergen constraints.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {dishes.map((dish) => (
                <article
                  key={dish.id}
                  className="bg-white border border-[#E7E5E4] rounded-xl overflow-hidden flex flex-col"
                >
                  <button
                    type="button"
                    onClick={() => onInspectDish(dish)}
                    className="aspect-[4/3] bg-[#F5F5F4] overflow-hidden"
                  >
                    <DishVisual src={pickDishImage(dish)} alt={dish.name} />
                  </button>
                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div>
                      <div className="text-xs text-[#57534E] truncate">
                        <span className="font-mono">{dish.id}</span> · {dish.restaurantName} · {dish.restaurantCity}
                      </div>
                      <button
                        type="button"
                        onClick={() => onInspectDish(dish)}
                        className="text-left font-medium text-[16px] text-[#1C1917] hover:text-[#C2410C] mt-1 leading-snug"
                      >
                        {dish.name}
                      </button>
                      <div className="text-xs text-[#57534E] mt-1">
                        <span className={dish.isVeg ? 'text-[#15803D] font-medium' : 'text-[#B91C1C] font-medium'}>
                          {dish.isVeg ? 'Veg' : 'Non-Veg'}
                        </span>
                        {dish.isJain ? ' · Jain' : ''} · {dish.spiceLevel}
                      </div>
                      <p className="text-[11px] text-[#78716C] mt-1.5 line-clamp-1">
                        Allergens: {dish.allergens.length > 0 ? dish.allergens.join(', ') : 'None listed'}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#F5F5F4]">
                      <span className="font-mono text-[15px] font-medium text-[#1C1917] tabular-nums">
                        {formatInr(dish.price)}
                      </span>
                      <button
                        type="button"
                        disabled={!dish.isAvailable}
                        onClick={() => onQuickAddDish(dish)}
                        className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-medium text-white bg-[#C2410C] hover:bg-[#9A3412] disabled:bg-[#A8A29E] disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap"
                      >
                        {dish.isAvailable ? (
                          <>
                            <Plus className="w-3.5 h-3.5" /> Add
                          </>
                        ) : (
                          'Unavailable'
                        )}
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
