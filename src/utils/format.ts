import type { Dish } from '../shared/types';

export const HERO_FEAST_IMAGE = '/src/assets/images/genie_hero_feast_1798102872438.jpg';

const DISH_IMAGES = {
  biryani: '/src/assets/images/dish_biryani_pot_1798102870905.jpg',
  dosa: '/src/assets/images/dish_dosa_platter_1798102871398.jpg',
  curry: '/src/assets/images/dish_paneer_curry_1798102872733.jpg',
  thali: '/src/assets/images/dish_thali_jain_1798102872957.jpg',
};

export function formatInr(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—';
  return `₹${Number(amount).toLocaleString('en-IN', {
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function pickDishImage(dish: Pick<Dish, 'name' | 'category' | 'isJain'>): string {
  const hay = `${dish.name} ${dish.category}`.toLowerCase();
  if (/biryani|pulao|rice|khichdi|pongal|bath/.test(hay)) return DISH_IMAGES.biryani;
  if (/dosa|dosai|idli|vada|pesarattu|uttapam|tiffin|breakfast|chaat|pav/.test(hay)) return DISH_IMAGES.dosa;
  if (dish.isJain || /thali|sattvic|dal|combo|meals|salad|healthy/.test(hay)) return DISH_IMAGES.thali;
  return DISH_IMAGES.curry;
}

export function pickRestaurantImage(cuisine: string[], hasJainOptions: boolean): string {
  const hay = cuisine.join(' ').toLowerCase();
  if (/biryani|hyderabadi|awadhi/.test(hay)) return DISH_IMAGES.biryani;
  if (/south indian|tiffin|chettinad|coastal/.test(hay)) return DISH_IMAGES.dosa;
  if (/jain|gujarati|rajasthani|maharashtrian|healthy/.test(hay) || hasJainOptions) return DISH_IMAGES.thali;
  return DISH_IMAGES.curry;
}

export function getOrCreateUserId(): string {
  const key = 'twiggy_user_id';
  let uid = localStorage.getItem(key);
  if (!uid) {
    uid = `user_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(key, uid);
  }
  return uid;
}
