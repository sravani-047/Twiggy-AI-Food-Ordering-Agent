import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { DatasetInfo, Dish, IntentCase, Restaurant } from '../src/shared/types.ts';
import { SAMPLE_DISHES, SAMPLE_INTENTS, SAMPLE_README, SAMPLE_RESTAURANTS } from './sampleDataset.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'twiggy.sqlite');

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  dbInstance = db;
  seedIfEmpty(db);
  return db;
}

function initSchema(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS restaurants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      locality TEXT NOT NULL,
      cuisine_json TEXT NOT NULL,
      rating REAL,
      price_for_two REAL,
      delivery_time_mins INTEGER,
      open_time TEXT,
      close_time TEXT,
      is_open_flag INTEGER,
      is_pure_veg INTEGER NOT NULL DEFAULT 0,
      has_jain_options INTEGER NOT NULL DEFAULT 0,
      address TEXT,
      description TEXT,
      raw_json TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_restaurants_city ON restaurants(city);
    CREATE INDEX IF NOT EXISTS idx_restaurants_name ON restaurants(name);

    CREATE TABLE IF NOT EXISTS dishes (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT,
      price REAL NOT NULL,
      is_veg INTEGER NOT NULL DEFAULT 1,
      is_jain INTEGER NOT NULL DEFAULT 0,
      spice_level TEXT NOT NULL DEFAULT 'Mild',
      ingredients_json TEXT NOT NULL,
      allergens_json TEXT NOT NULL,
      is_available INTEGER NOT NULL DEFAULT 1,
      calories INTEGER,
      prep_time_mins INTEGER,
      rating REAL,
      raw_json TEXT,
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_dishes_restaurant ON dishes(restaurant_id);
    CREATE INDEX IF NOT EXISTS idx_dishes_price ON dishes(price);
    CREATE INDEX IF NOT EXISTS idx_dishes_veg ON dishes(is_veg);
    CREATE INDEX IF NOT EXISTS idx_dishes_jain ON dishes(is_jain);
    CREATE INDEX IF NOT EXISTS idx_dishes_spice ON dishes(spice_level);
    CREATE INDEX IF NOT EXISTS idx_dishes_available ON dishes(is_available);

    CREATE TABLE IF NOT EXISTS carts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      restaurant_id TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_carts_user ON carts(user_id);

    CREATE TABLE IF NOT EXISTS cart_items (
      cart_id TEXT NOT NULL,
      dish_id TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      special_instructions TEXT,
      PRIMARY KEY (cart_id, dish_id),
      FOREIGN KEY (cart_id) REFERENCES carts(id) ON DELETE CASCADE,
      FOREIGN KEY (dish_id) REFERENCES dishes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      cart_id TEXT,
      restaurant_id TEXT,
      restaurant_name TEXT,
      subtotal REAL NOT NULL,
      delivery_fee REAL NOT NULL,
      tax REAL NOT NULL,
      total REAL NOT NULL,
      status TEXT NOT NULL,
      delivery_address TEXT NOT NULL,
      payment_method TEXT NOT NULL,
      notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);

    CREATE TABLE IF NOT EXISTS order_items (
      order_id TEXT NOT NULL,
      dish_id TEXT NOT NULL,
      dish_name TEXT NOT NULL,
      unit_price REAL NOT NULL,
      quantity INTEGER NOT NULL,
      line_total REAL NOT NULL,
      is_veg INTEGER NOT NULL,
      is_jain INTEGER NOT NULL,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS intents (
      id TEXT PRIMARY KEY,
      utterance TEXT NOT NULL,
      intent TEXT NOT NULL,
      expected_tools_json TEXT NOT NULL,
      expected_filters_json TEXT,
      notes TEXT
    );
  `);
}

function seedIfEmpty(db: DatabaseSync) {
  const row = db.prepare('SELECT COUNT(*) AS count FROM restaurants').get() as { count: number };
  if (row.count === 0) {
    replaceDataset(db, {
      source: 'sample_preview',
      sourceLabel: 'Sample Preview (18 restaurants · 108 dishes)',
      restaurants: SAMPLE_RESTAURANTS,
      dishes: SAMPLE_DISHES,
      intents: SAMPLE_INTENTS,
      readmeMarkdown: SAMPLE_README,
      filesLoaded: ['sample_preview'],
      warnings: [
        'Official Twiggy Genie v1 dataset ZIP was not attached. Sample preview data is loaded across 6 cities; upload the official ZIP anytime in Dataset & API.',
      ],
    });
  }
}

export interface ReplaceDatasetInput {
  source: DatasetInfo['source'];
  sourceLabel: string;
  restaurants: Restaurant[];
  dishes: Dish[];
  intents: IntentCase[];
  readmeMarkdown: string | null;
  filesLoaded: string[];
  warnings: string[];
}

export function replaceDataset(db: DatabaseSync, input: ReplaceDatasetInput): DatasetInfo {
  const now = new Date().toISOString();
  const cities = Array.from(new Set(input.restaurants.map((r) => r.city).filter(Boolean))).sort();

  const insertRestaurant = db.prepare(`
    INSERT INTO restaurants (
      id, name, city, locality, cuisine_json, rating, price_for_two,
      delivery_time_mins, open_time, close_time, is_open_flag, is_pure_veg,
      has_jain_options, address, description, raw_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertDish = db.prepare(`
    INSERT INTO dishes (
      id, restaurant_id, name, category, description, price, is_veg, is_jain,
      spice_level, ingredients_json, allergens_json, is_available, calories,
      prep_time_mins, rating, raw_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertIntent = db.prepare(`
    INSERT INTO intents (
      id, utterance, intent, expected_tools_json, expected_filters_json, notes
    ) VALUES (?, ?, ?, ?, ?, ?)
  `);

  const upsertMeta = db.prepare(`
    INSERT INTO meta (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `);

  db.exec('BEGIN TRANSACTION;');
  try {
    // Clear carts items referencing old dish IDs if catalog changed
    db.exec('DELETE FROM cart_items;');
    db.exec('UPDATE carts SET restaurant_id = NULL, updated_at = \'' + now + '\';');
    db.exec('DELETE FROM dishes;');
    db.exec('DELETE FROM restaurants;');
    db.exec('DELETE FROM intents;');

    const restaurantIds = new Set<string>();
    for (const r of input.restaurants) {
      if (!r.id || restaurantIds.has(r.id)) continue;
      restaurantIds.add(r.id);
      insertRestaurant.run(
        r.id,
        r.name,
        r.city,
        r.locality || '',
        JSON.stringify(r.cuisine ?? []),
        r.rating,
        r.priceForTwo,
        r.deliveryTimeMins,
        r.openTime,
        r.closeTime,
        r.isOpenFlag === null || r.isOpenFlag === undefined ? null : r.isOpenFlag ? 1 : 0,
        r.isPureVeg ? 1 : 0,
        r.hasJainOptions ? 1 : 0,
        r.address,
        r.description,
        r.raw ? JSON.stringify(r.raw) : null
      );
    }

    let insertedDishes = 0;
    const dishIds = new Set<string>();
    for (const d of input.dishes) {
      if (!d.id || dishIds.has(d.id)) continue;
      if (!restaurantIds.has(d.restaurantId)) continue;
      dishIds.add(d.id);
      insertDish.run(
        d.id,
        d.restaurantId,
        d.name,
        d.category || 'Mains',
        d.description,
        d.price,
        d.isVeg ? 1 : 0,
        d.isJain ? 1 : 0,
        d.spiceLevel || 'Mild',
        JSON.stringify(d.ingredients ?? []),
        JSON.stringify(d.allergens ?? []),
        d.isAvailable ? 1 : 0,
        d.calories,
        d.prepTimeMins,
        d.rating,
        d.raw ? JSON.stringify(d.raw) : null
      );
      insertedDishes += 1;
    }

    let insertedIntents = 0;
    const intentIds = new Set<string>();
    for (const item of input.intents) {
      const id = item.id || `INT${String(insertedIntents + 1).padStart(2, '0')}`;
      if (intentIds.has(id)) continue;
      intentIds.add(id);
      insertIntent.run(
        id,
        item.utterance,
        item.intent,
        JSON.stringify(item.expectedTools ?? []),
        item.expectedFilters ? JSON.stringify(item.expectedFilters) : null,
        item.notes
      );
      insertedIntents += 1;
    }

    const info: DatasetInfo = {
      source: input.source,
      sourceLabel: input.sourceLabel,
      importedAt: now,
      restaurantCount: restaurantIds.size,
      dishCount: insertedDishes,
      intentCount: insertedIntents,
      cities,
      readmeMarkdown: input.readmeMarkdown,
      filesLoaded: input.filesLoaded,
      warnings: input.warnings,
    };

    upsertMeta.run('dataset_info', JSON.stringify(info));
    db.exec('COMMIT;');
    return info;
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function getDatasetInfo(): DatasetInfo {
  const db = getDb();
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get('dataset_info') as
    | { value: string }
    | undefined;
  if (!row) {
    return {
      source: 'sample_preview',
      sourceLabel: 'Sample Preview',
      importedAt: new Date().toISOString(),
      restaurantCount: 0,
      dishCount: 0,
      intentCount: 0,
      cities: [],
      readmeMarkdown: null,
      filesLoaded: [],
      warnings: [],
    };
  }
  return JSON.parse(row.value) as DatasetInfo;
}

export function resetToSampleDataset(): DatasetInfo {
  const db = getDb();
  return replaceDataset(db, {
    source: 'sample_preview',
    sourceLabel: 'Sample Preview (18 restaurants · 108 dishes)',
    restaurants: SAMPLE_RESTAURANTS,
    dishes: SAMPLE_DISHES,
    intents: SAMPLE_INTENTS,
    readmeMarkdown: SAMPLE_README,
    filesLoaded: ['sample_preview'],
    warnings: [
      'Official Twiggy Genie v1 dataset ZIP was not attached. Sample preview data is loaded across 6 cities; upload the official ZIP anytime in Dataset & API.',
    ],
  });
}
