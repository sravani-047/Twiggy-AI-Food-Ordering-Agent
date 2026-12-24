import crypto from 'node:crypto';
import type {
  Cart,
  CartItem,
  Dish,
  IntentCase,
  Order,
  OrderItem,
  OrderStatus,
  RestaurantWithStatus,
} from '../src/shared/types.ts';
import { getDb } from './db.ts';

function parseTimeToMins(time: string | null): number | null {
  if (!time) return null;
  const m = time.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function getCurrentTimeMinsInIST(): { mins: number; label: string } {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const label = formatter.format(new Date());
  const [h, m] = label.split(':').map(Number);
  return { mins: h * 60 + m, label };
}

export function evaluateOpeningStatus(
  openTime: string | null,
  closeTime: string | null,
  isOpenFlag: number | null,
  atTime?: string
): { isOpenNow: boolean; openStatusReason: string } {
  if (isOpenFlag === 1) {
    return {
      isOpenNow: true,
      openStatusReason: openTime && closeTime ? `Open (${openTime}–${closeTime})` : 'Marked open',
    };
  }
  if (isOpenFlag === 0) {
    return {
      isOpenNow: false,
      openStatusReason: openTime && closeTime ? `Closed (hours ${openTime}–${closeTime})` : 'Marked closed',
    };
  }

  const start = parseTimeToMins(openTime);
  const end = parseTimeToMins(closeTime);
  if (start === null || end === null) {
    return { isOpenNow: true, openStatusReason: 'Hours not specified in dataset' };
  }

  const check = atTime && parseTimeToMins(atTime) !== null
    ? { mins: parseTimeToMins(atTime)!, label: atTime }
    : getCurrentTimeMinsInIST();

  // Normal window vs overnight window
  const openNow =
    start <= end
      ? check.mins >= start && check.mins <= end
      : check.mins >= start || check.mins <= end;

  return {
    isOpenNow: openNow,
    openStatusReason: openNow
      ? `Open now · ${openTime}–${closeTime} IST`
      : `Closed · opens at ${openTime} IST`,
  };
}

function mapRestaurantRow(row: Record<string, unknown>, atTime?: string): RestaurantWithStatus {
  const openTime = (row.open_time as string | null) ?? null;
  const closeTime = (row.close_time as string | null) ?? null;
  const isOpenFlag = row.is_open_flag === null || row.is_open_flag === undefined ? null : Number(row.is_open_flag);
  const { isOpenNow, openStatusReason } = evaluateOpeningStatus(openTime, closeTime, isOpenFlag, atTime);

  return {
    id: String(row.id),
    name: String(row.name),
    city: String(row.city),
    locality: String(row.locality ?? ''),
    cuisine: JSON.parse(String(row.cuisine_json ?? '[]')) as string[],
    rating: row.rating === null || row.rating === undefined ? null : Number(row.rating),
    priceForTwo: row.price_for_two === null || row.price_for_two === undefined ? null : Number(row.price_for_two),
    deliveryTimeMins:
      row.delivery_time_mins === null || row.delivery_time_mins === undefined
        ? null
        : Number(row.delivery_time_mins),
    openTime,
    closeTime,
    isOpenFlag: isOpenFlag === null ? null : isOpenFlag === 1,
    isPureVeg: Number(row.is_pure_veg) === 1,
    hasJainOptions: Number(row.has_jain_options) === 1,
    address: (row.address as string | null) ?? null,
    description: (row.description as string | null) ?? null,
    isOpenNow,
    openStatusReason,
    dishCount: Number(row.dish_count ?? 0),
  };
}

function mapDishRow(row: Record<string, unknown>): Dish {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    restaurantName: row.restaurant_name ? String(row.restaurant_name) : undefined,
    restaurantCity: row.restaurant_city ? String(row.restaurant_city) : undefined,
    name: String(row.name),
    category: String(row.category ?? 'Menu'),
    description: (row.description as string | null) ?? null,
    price: Number(row.price ?? 0),
    isVeg: Number(row.is_veg) === 1,
    isJain: Number(row.is_jain) === 1,
    spiceLevel: String(row.spice_level ?? 'Unspecified'),
    ingredients: JSON.parse(String(row.ingredients_json ?? '[]')) as string[],
    allergens: JSON.parse(String(row.allergens_json ?? '[]')) as string[],
    isAvailable: Number(row.is_available) === 1,
    calories: row.calories === null || row.calories === undefined ? null : Number(row.calories),
    prepTimeMins:
      row.prep_time_mins === null || row.prep_time_mins === undefined ? null : Number(row.prep_time_mins),
    rating: row.rating === null || row.rating === undefined ? null : Number(row.rating),
  };
}

export interface ListRestaurantsParams {
  query?: string;
  city?: string;
  cuisine?: string;
  pureVeg?: boolean;
  jainOnly?: boolean;
  openNow?: boolean;
  minRating?: number;
  limit?: number;
  offset?: number;
  atTime?: string;
}

export function listRestaurants(params: ListRestaurantsParams = {}): {
  restaurants: RestaurantWithStatus[];
  total: number;
  cities: string[];
} {
  const db = getDb();
  const clauses: string[] = [];
  const binds: Array<string | number> = [];

  if (params.city && params.city.trim().toLowerCase() !== 'all') {
    clauses.push('LOWER(r.city) = LOWER(?)');
    binds.push(params.city.trim());
  }
  if (params.query && params.query.trim()) {
    const q = `%${params.query.trim().toLowerCase()}%`;
    clauses.push('(LOWER(r.name) LIKE ? OR LOWER(r.locality) LIKE ? OR LOWER(r.cuisine_json) LIKE ? OR LOWER(COALESCE(r.description, \'\')) LIKE ?)');
    binds.push(q, q, q, q);
  }
  if (params.cuisine && params.cuisine.trim()) {
    clauses.push('LOWER(r.cuisine_json) LIKE ?');
    binds.push(`%${params.cuisine.trim().toLowerCase()}%`);
  }
  if (params.pureVeg === true) {
    clauses.push('r.is_pure_veg = 1');
  }
  if (params.jainOnly === true) {
    clauses.push('r.has_jain_options = 1');
  }
  if (params.minRating !== undefined && Number.isFinite(params.minRating)) {
    clauses.push('r.rating >= ?');
    binds.push(params.minRating);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const sql = `
    SELECT r.*, (SELECT COUNT(*) FROM dishes d WHERE d.restaurant_id = r.id) AS dish_count
    FROM restaurants r
    ${where}
    ORDER BY COALESCE(r.rating, 0) DESC, r.id ASC
  `;

  const rows = db.prepare(sql).all(...binds) as Array<Record<string, unknown>>;
  let list = rows.map((r) => mapRestaurantRow(r, params.atTime));

  if (params.openNow === true) {
    list = list.filter((r) => r.isOpenNow);
  } else if (params.openNow === false) {
    list = list.filter((r) => !r.isOpenNow);
  }

  const total = list.length;
  const offset = Math.max(0, params.offset ?? 0);
  const limit = Math.min(200, Math.max(1, params.limit ?? 50));
  const citiesRows = db.prepare('SELECT DISTINCT city FROM restaurants ORDER BY city ASC').all() as Array<{ city: string }>;

  return {
    restaurants: list.slice(offset, offset + limit),
    total,
    cities: citiesRows.map((c) => c.city),
  };
}

export function getRestaurantDetails(restaurantId: string, atTime?: string): (RestaurantWithStatus & { menu: Dish[]; categories: string[] }) | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT r.*, (SELECT COUNT(*) FROM dishes d WHERE d.restaurant_id = r.id) AS dish_count
       FROM restaurants r WHERE UPPER(r.id) = UPPER(?)`
    )
    .get(restaurantId.trim()) as Record<string, unknown> | undefined;

  if (!row) return null;
  const restaurant = mapRestaurantRow(row, atTime);
  const dishRows = db
    .prepare(
      `SELECT d.*, r.name AS restaurant_name, r.city AS restaurant_city
       FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE d.restaurant_id = ?
       ORDER BY d.category ASC, d.price ASC`
    )
    .all(restaurant.id) as Array<Record<string, unknown>>;

  const menu = dishRows.map(mapDishRow);
  const categories = Array.from(new Set(menu.map((d) => d.category)));

  return {
    ...restaurant,
    menu,
    categories,
  };
}

export interface SearchDishesParams {
  query?: string;
  restaurantId?: string;
  city?: string;
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  isVeg?: boolean;
  isJain?: boolean;
  spiceLevel?: string;
  availableOnly?: boolean;
  excludeAllergens?: string[];
  includeIngredient?: string;
  excludeIngredient?: string;
  limit?: number;
  offset?: number;
}

export function searchDishes(params: SearchDishesParams = {}): {
  dishes: Dish[];
  total: number;
  facets: {
    allergens: string[];
    spiceLevels: string[];
    categories: string[];
  };
} {
  const db = getDb();
  const clauses: string[] = [];
  const binds: Array<string | number> = [];

  if (params.restaurantId && params.restaurantId.trim()) {
    clauses.push('UPPER(d.restaurant_id) = UPPER(?)');
    binds.push(params.restaurantId.trim());
  }
  if (params.city && params.city.trim().toLowerCase() !== 'all') {
    clauses.push('LOWER(r.city) = LOWER(?)');
    binds.push(params.city.trim());
  }
  if (params.category && params.category.trim().toLowerCase() !== 'all') {
    clauses.push('LOWER(d.category) = LOWER(?)');
    binds.push(params.category.trim());
  }
  if (params.query && params.query.trim()) {
    const q = `%${params.query.trim().toLowerCase()}%`;
    clauses.push(
      '(LOWER(d.name) LIKE ? OR LOWER(COALESCE(d.description, \'\')) LIKE ? OR LOWER(d.category) LIKE ? OR LOWER(d.ingredients_json) LIKE ? OR LOWER(r.name) LIKE ?)'
    );
    binds.push(q, q, q, q, q);
  }
  if (params.minPrice !== undefined && Number.isFinite(params.minPrice)) {
    clauses.push('d.price >= ?');
    binds.push(params.minPrice);
  }
  if (params.maxPrice !== undefined && Number.isFinite(params.maxPrice)) {
    clauses.push('d.price <= ?');
    binds.push(params.maxPrice);
  }
  if (params.isVeg === true) {
    clauses.push('d.is_veg = 1');
  } else if (params.isVeg === false) {
    clauses.push('d.is_veg = 0');
  }
  if (params.isJain === true) {
    clauses.push('d.is_jain = 1');
  }
  if (params.spiceLevel && params.spiceLevel.trim().toLowerCase() !== 'all') {
    clauses.push('LOWER(d.spice_level) = LOWER(?)');
    binds.push(params.spiceLevel.trim());
  }
  if (params.availableOnly === true) {
    clauses.push('d.is_available = 1');
  } else if (params.availableOnly === false) {
    clauses.push('d.is_available = 0');
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const sql = `
    SELECT d.*, r.name AS restaurant_name, r.city AS restaurant_city
    FROM dishes d
    JOIN restaurants r ON r.id = d.restaurant_id
    ${where}
    ORDER BY d.is_available DESC, COALESCE(d.rating, 0) DESC, d.price ASC
  `;

  const rows = db.prepare(sql).all(...binds) as Array<Record<string, unknown>>;
  let dishes = rows.map(mapDishRow);

  // Allergen & ingredient checks (case-insensitive substring match for accuracy)
  if (params.excludeAllergens && params.excludeAllergens.length > 0) {
    const blocked = params.excludeAllergens.map((a) => a.trim().toLowerCase()).filter(Boolean);
    dishes = dishes.filter((d) => {
      const dishAllergens = d.allergens.map((a) => a.toLowerCase());
      const dishIngredients = d.ingredients.map((i) => i.toLowerCase());
      return !blocked.some(
        (b) =>
          dishAllergens.some((da) => da.includes(b) || b.includes(da)) ||
          (b === 'nuts' &&
            dishAllergens.some((da) => ['cashew', 'almond', 'pistachio', 'walnut', 'peanut', 'nut'].some((n) => da.includes(n)))) ||
          (b === 'dairy' &&
            dishIngredients.some((ing) => ['milk', 'paneer', 'ghee', 'butter', 'cream', 'curd', 'yogurt', 'cheese'].some((x) => ing.includes(x))))
      );
    });
  }

  if (params.includeIngredient && params.includeIngredient.trim()) {
    const target = params.includeIngredient.trim().toLowerCase();
    dishes = dishes.filter((d) =>
      d.ingredients.some((i) => i.toLowerCase().includes(target)) ||
      (d.description ?? '').toLowerCase().includes(target)
    );
  }

  if (params.excludeIngredient && params.excludeIngredient.trim()) {
    const target = params.excludeIngredient.trim().toLowerCase();
    dishes = dishes.filter(
      (d) =>
        !d.ingredients.some((i) => i.toLowerCase().includes(target)) &&
        !(d.description ?? '').toLowerCase().includes(target)
    );
  }

  const total = dishes.length;
  const offset = Math.max(0, params.offset ?? 0);
  const limit = Math.min(200, Math.max(1, params.limit ?? 40));

  const allAllergensRows = db.prepare('SELECT allergens_json FROM dishes').all() as Array<{ allergens_json: string }>;
  const allergenSet = new Set<string>();
  for (const r of allAllergensRows) {
    for (const a of JSON.parse(r.allergens_json) as string[]) {
      if (a) allergenSet.add(a);
    }
  }
  const spiceRows = db.prepare('SELECT DISTINCT spice_level FROM dishes ORDER BY spice_level ASC').all() as Array<{ spice_level: string }>;
  const catRows = db.prepare('SELECT DISTINCT category FROM dishes ORDER BY category ASC').all() as Array<{ category: string }>;

  return {
    dishes: dishes.slice(offset, offset + limit),
    total,
    facets: {
      allergens: Array.from(allergenSet).sort(),
      spiceLevels: spiceRows.map((s) => s.spice_level).filter(Boolean),
      categories: catRows.map((c) => c.category).filter(Boolean),
    },
  };
}

export function getDishDetails(dishId: string): Dish | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT d.*, r.name AS restaurant_name, r.city AS restaurant_city
       FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE UPPER(d.id) = UPPER(?)`
    )
    .get(dishId.trim()) as Record<string, unknown> | undefined;
  return row ? mapDishRow(row) : null;
}

// ---------- CARTS ----------

const FREE_DELIVERY_THRESHOLD = 499;
const DELIVERY_FEE = 40;
const GST_RATE = 0.05;

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

export function getOrCreateCart(userId: string): Cart {
  const db = getDb();
  const cleanUser = (userId || 'guest').trim();
  const existing = db
    .prepare('SELECT id FROM carts WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1')
    .get(cleanUser) as { id: string } | undefined;

  if (existing) {
    return buildCart(existing.id);
  }

  const cartId = `CRT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();
  db.prepare('INSERT INTO carts (id, user_id, restaurant_id, updated_at) VALUES (?, ?, ?, ?)').run(
    cartId,
    cleanUser,
    null,
    now
  );
  return buildCart(cartId);
}

export function getCartById(cartId: string): Cart | null {
  const db = getDb();
  const row = db.prepare('SELECT id FROM carts WHERE id = ?').get(cartId) as { id: string } | undefined;
  return row ? buildCart(row.id) : null;
}

function buildCart(cartId: string): Cart {
  const db = getDb();
  const cartRow = db.prepare('SELECT * FROM carts WHERE id = ?').get(cartId) as Record<string, unknown>;
  const itemRows = db
    .prepare(
      `SELECT ci.quantity, ci.special_instructions, d.*, r.name AS restaurant_name
       FROM cart_items ci
       JOIN dishes d ON d.id = ci.dish_id
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE ci.cart_id = ?
       ORDER BY d.name ASC`
    )
    .all(cartId) as Array<Record<string, unknown>>;

  const items: CartItem[] = itemRows.map((row) => {
    const qty = Number(row.quantity);
    const unitPrice = Number(row.price);
    return {
      dishId: String(row.id),
      restaurantId: String(row.restaurant_id),
      restaurantName: String(row.restaurant_name),
      dishName: String(row.name),
      unitPrice,
      quantity: qty,
      lineTotal: roundMoney(unitPrice * qty),
      isVeg: Number(row.is_veg) === 1,
      isJain: Number(row.is_jain) === 1,
      spiceLevel: String(row.spice_level ?? 'Mild'),
      isAvailable: Number(row.is_available) === 1,
      allergens: JSON.parse(String(row.allergens_json ?? '[]')) as string[],
      specialInstructions: (row.special_instructions as string | null) ?? null,
    };
  });

  const itemCount = items.reduce((acc, it) => acc + it.quantity, 0);
  const subtotal = roundMoney(items.reduce((acc, it) => acc + it.lineTotal, 0));
  const deliveryFee = items.length === 0 || subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_FEE;
  const tax = roundMoney(subtotal * GST_RATE);
  const total = roundMoney(subtotal + deliveryFee + tax);

  const firstRestaurant = items[0];

  return {
    id: String(cartRow.id),
    userId: String(cartRow.user_id),
    restaurantId: firstRestaurant ? firstRestaurant.restaurantId : null,
    restaurantName: firstRestaurant ? firstRestaurant.restaurantName : null,
    items,
    itemCount,
    subtotal,
    deliveryFee,
    tax,
    total,
    updatedAt: String(cartRow.updated_at),
  };
}

export function addItemToCart(
  userId: string,
  dishId: string,
  quantity: number = 1,
  specialInstructions?: string,
  replaceIfDifferentRestaurant: boolean = false
): { cart: Cart; error?: string; conflictRestaurant?: string } {
  const db = getDb();
  const cart = getOrCreateCart(userId);
  const dish = getDishDetails(dishId);

  if (!dish) {
    return { cart, error: `Dish ${dishId} was not found.` };
  }
  if (!dish.isAvailable) {
    return { cart, error: `${dish.name} (${dish.id}) is currently unavailable.` };
  }

  const qty = Math.max(1, Math.min(20, Math.round(quantity || 1)));

  if (cart.restaurantId && cart.restaurantId !== dish.restaurantId) {
    if (!replaceIfDifferentRestaurant) {
      return {
        cart,
        conflictRestaurant: cart.restaurantName ?? cart.restaurantId,
        error: `Your cart already has items from ${cart.restaurantName}. Clear the cart or confirm replace to order from ${dish.restaurantName}.`,
      };
    }
    db.prepare('DELETE FROM cart_items WHERE cart_id = ?').run(cart.id);
  }

  const existing = db
    .prepare('SELECT quantity FROM cart_items WHERE cart_id = ? AND dish_id = ?')
    .get(cart.id, dish.id) as { quantity: number } | undefined;

  if (existing) {
    const newQty = Math.min(20, existing.quantity + qty);
    db.prepare('UPDATE cart_items SET quantity = ?, special_instructions = COALESCE(?, special_instructions) WHERE cart_id = ? AND dish_id = ?').run(
      newQty,
      specialInstructions ?? null,
      cart.id,
      dish.id
    );
  } else {
    db.prepare('INSERT INTO cart_items (cart_id, dish_id, quantity, special_instructions) VALUES (?, ?, ?, ?)').run(
      cart.id,
      dish.id,
      qty,
      specialInstructions ?? null
    );
  }

  const now = new Date().toISOString();
  db.prepare('UPDATE carts SET restaurant_id = ?, updated_at = ? WHERE id = ?').run(
    dish.restaurantId,
    now,
    cart.id
  );

  return { cart: buildCart(cart.id) };
}

export function updateCartItemQuantity(userId: string, dishId: string, quantity: number): Cart {
  const db = getDb();
  const cart = getOrCreateCart(userId);
  const cleanQty = Math.round(quantity);
  const now = new Date().toISOString();

  if (cleanQty <= 0) {
    db.prepare('DELETE FROM cart_items WHERE cart_id = ? AND UPPER(dish_id) = UPPER(?)').run(
      cart.id,
      dishId
    );
  } else {
    db.prepare('UPDATE cart_items SET quantity = ? WHERE cart_id = ? AND UPPER(dish_id) = UPPER(?)').run(
      Math.min(20, cleanQty),
      cart.id,
      dishId
    );
  }

  const remaining = db
    .prepare(
      `SELECT d.restaurant_id FROM cart_items ci JOIN dishes d ON d.id = ci.dish_id WHERE ci.cart_id = ? LIMIT 1`
    )
    .get(cart.id) as { restaurant_id: string } | undefined;

  db.prepare('UPDATE carts SET restaurant_id = ?, updated_at = ? WHERE id = ?').run(
    remaining?.restaurant_id ?? null,
    now,
    cart.id
  );

  return buildCart(cart.id);
}

export function removeCartItem(userId: string, dishId: string): Cart {
  return updateCartItemQuantity(userId, dishId, 0);
}

export function clearCart(userId: string): Cart {
  const db = getDb();
  const cart = getOrCreateCart(userId);
  db.prepare('DELETE FROM cart_items WHERE cart_id = ?').run(cart.id);
  db.prepare('UPDATE carts SET restaurant_id = NULL, updated_at = ? WHERE id = ?').run(
    new Date().toISOString(),
    cart.id
  );
  return buildCart(cart.id);
}

// ---------- ORDERS ----------

function mapOrderRow(row: Record<string, unknown>, items: OrderItem[]): Order {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    cartId: (row.cart_id as string | null) ?? null,
    restaurantId: (row.restaurant_id as string | null) ?? null,
    restaurantName: (row.restaurant_name as string | null) ?? null,
    items,
    subtotal: Number(row.subtotal),
    deliveryFee: Number(row.delivery_fee),
    tax: Number(row.tax),
    total: Number(row.total),
    status: String(row.status) as OrderStatus,
    deliveryAddress: String(row.delivery_address),
    paymentMethod: String(row.payment_method),
    notes: (row.notes as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function placeOrder(
  userId: string,
  deliveryAddress: string,
  paymentMethod: string = 'UPI',
  notes?: string
): { order?: Order; error?: string } {
  const db = getDb();
  const cart = getOrCreateCart(userId);
  if (cart.items.length === 0) {
    return { error: 'Cannot place an order with an empty cart.' };
  }
  const cleanAddress = deliveryAddress.trim();
  if (!cleanAddress) {
    return { error: 'A delivery address is required to place the order.' };
  }

  const orderId = `ORD-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();

  db.exec('BEGIN TRANSACTION;');
  try {
    db.prepare(`
      INSERT INTO orders (
        id, user_id, cart_id, restaurant_id, restaurant_name,
        subtotal, delivery_fee, tax, total, status,
        delivery_address, payment_method, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      orderId,
      cart.userId,
      cart.id,
      cart.restaurantId,
      cart.restaurantName,
      cart.subtotal,
      cart.deliveryFee,
      cart.tax,
      cart.total,
      'CONFIRMED',
      cleanAddress,
      paymentMethod || 'UPI',
      notes ?? null,
      now,
      now
    );

    const insertItem = db.prepare(`
      INSERT INTO order_items (
        order_id, dish_id, dish_name, unit_price, quantity, line_total, is_veg, is_jain
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const item of cart.items) {
      insertItem.run(
        orderId,
        item.dishId,
        item.dishName,
        item.unitPrice,
        item.quantity,
        item.lineTotal,
        item.isVeg ? 1 : 0,
        item.isJain ? 1 : 0
      );
    }

    db.prepare('DELETE FROM cart_items WHERE cart_id = ?').run(cart.id);
    db.prepare('UPDATE carts SET restaurant_id = NULL, updated_at = ? WHERE id = ?').run(now, cart.id);

    db.exec('COMMIT;');
    const order = getOrderById(orderId);
    return { order: order ?? undefined };
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function listOrders(userId?: string): Order[] {
  const db = getDb();
  const rows = userId
    ? (db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC').all(userId) as Array<Record<string, unknown>>)
    : (db.prepare('SELECT * FROM orders ORDER BY created_at DESC').all() as Array<Record<string, unknown>>);

  return rows.map((row) => {
    const itemRows = db
      .prepare('SELECT * FROM order_items WHERE order_id = ?')
      .all(String(row.id)) as Array<Record<string, unknown>>;
    const items: OrderItem[] = itemRows.map((i) => ({
      dishId: String(i.dish_id),
      dishName: String(i.dish_name),
      unitPrice: Number(i.unit_price),
      quantity: Number(i.quantity),
      lineTotal: Number(i.line_total),
      isVeg: Number(i.is_veg) === 1,
      isJain: Number(i.is_jain) === 1,
    }));
    return mapOrderRow(row, items);
  });
}

export function getOrderById(orderId: string): Order | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM orders WHERE UPPER(id) = UPPER(?)')
    .get(orderId.trim()) as Record<string, unknown> | undefined;
  if (!row) return null;
  const itemRows = db
    .prepare('SELECT * FROM order_items WHERE order_id = ?')
    .all(String(row.id)) as Array<Record<string, unknown>>;
  const items: OrderItem[] = itemRows.map((i) => ({
    dishId: String(i.dish_id),
    dishName: String(i.dish_name),
    unitPrice: Number(i.unit_price),
    quantity: Number(i.quantity),
    lineTotal: Number(i.line_total),
    isVeg: Number(i.is_veg) === 1,
    isJain: Number(i.is_jain) === 1,
  }));
  return mapOrderRow(row, items);
}

export function updateOrderStatus(orderId: string, status: OrderStatus): Order | null {
  const db = getDb();
  const existing = getOrderById(orderId);
  if (!existing) return null;
  db.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?').run(
    status,
    new Date().toISOString(),
    existing.id
  );
  return getOrderById(existing.id);
}

export function listIntents(): IntentCase[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM intents ORDER BY id ASC').all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    utterance: String(r.utterance),
    intent: String(r.intent),
    expectedTools: JSON.parse(String(r.expected_tools_json ?? '[]')) as string[],
    expectedFilters: r.expected_filters_json
      ? (JSON.parse(String(r.expected_filters_json)) as Record<string, unknown>)
      : null,
    notes: (r.notes as string | null) ?? null,
  }));
}
