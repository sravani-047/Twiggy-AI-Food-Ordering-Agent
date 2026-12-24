import JSZip from 'jszip';
import type { DatasetInfo, Dish, IntentCase, Restaurant } from '../src/shared/types.ts';
import { getDb, replaceDataset } from './db.ts';

function parseCsv(text: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const clean = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
        i += 1;
      } else if (ch === '\n' || ch === '\r') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());
  const records: Array<Record<string, string>> = [];
  for (let i = 1; i < rows.length; i += 1) {
    const cols = rows[i];
    if (cols.every((c) => c.trim() === '')) continue;
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = (cols[idx] ?? '').trim();
    });
    records.push(obj);
  }
  return records;
}

function parseBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'y', 'veg', 'vegetarian', 'available', 'open', 'jain'].includes(v)) {
      return true;
    }
    if (['false', '0', 'no', 'n', 'non-veg', 'non_veg', 'nonveg', 'unavailable', 'closed', 'out_of_stock'].includes(v)) {
      return false;
    }
  }
  return fallback;
}

function parseNullableBool(value: unknown): boolean | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'open'].includes(v)) return true;
    if (['false', '0', 'no', 'closed'].includes(v)) return false;
  }
  return null;
}

function parseNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const cleaned = value.replace(/[₹$,\s]/g, '').trim();
    if (!cleaned) return null;
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

function parseStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => String(item).trim())
      .filter((s) => s.length > 0 && s.toLowerCase() !== 'none');
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed || trimmed.toLowerCase() === 'none' || trimmed === '[]') return [];
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed.map((x) => String(x).trim()).filter(Boolean);
        }
      } catch {
        // Fall through to delimiter split
      }
    }
    return trimmed
      .split(/[;,|]/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s.toLowerCase() !== 'none');
  }
  return [];
}

function pick<T = unknown>(obj: Record<string, unknown>, keys: string[]): T | undefined {
  for (const k of keys) {
    if (k in obj && obj[k] !== undefined && obj[k] !== null && obj[k] !== '') {
      return obj[k] as T;
    }
    const lower = k.toLowerCase();
    const matchKey = Object.keys(obj).find((ok) => ok.toLowerCase() === lower);
    if (matchKey && obj[matchKey] !== undefined && obj[matchKey] !== null && obj[matchKey] !== '') {
      return obj[matchKey] as T;
    }
  }
  return undefined;
}

function normalizeTime(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const s = val.trim();
  const match = s.match(/^(\d{1,2}):(\d{2})/);
  if (match) {
    const hh = String(Number(match[1])).padStart(2, '0');
    const mm = match[2];
    return `${hh}:${mm}`;
  }
  return s || null;
}

function extractHours(obj: Record<string, unknown>): { openTime: string | null; closeTime: string | null } {
  const directOpen = pick<string>(obj, ['open_time', 'openTime', 'opens_at', 'opening_time']);
  const directClose = pick<string>(obj, ['close_time', 'closeTime', 'closes_at', 'closing_time']);
  if (directOpen || directClose) {
    return { openTime: normalizeTime(directOpen), closeTime: normalizeTime(directClose) };
  }
  const hours = pick<unknown>(obj, ['hours', 'opening_hours', 'openingHours', 'timings']);
  if (typeof hours === 'string') {
    const m = hours.match(/(\d{1,2}:\d{2})\s*[-–to]+\s*(\d{1,2}:\d{2})/i);
    if (m) return { openTime: normalizeTime(m[1]), closeTime: normalizeTime(m[2]) };
  } else if (hours && typeof hours === 'object') {
    const ho = hours as Record<string, unknown>;
    return {
      openTime: normalizeTime(pick(ho, ['open', 'opens', 'start'])),
      closeTime: normalizeTime(pick(ho, ['close', 'closes', 'end'])),
    };
  }
  return { openTime: null, closeTime: null };
}

function normalizeRestaurant(raw: Record<string, unknown>): Restaurant | null {
  const id = String(pick(raw, ['restaurant_id', 'restaurantId', 'id']) ?? '').trim();
  const name = String(pick(raw, ['name', 'restaurant_name', 'restaurantName', 'title']) ?? '').trim();
  if (!id || !name) return null;

  const { openTime, closeTime } = extractHours(raw);
  const cuisines = parseStringArray(pick(raw, ['cuisines', 'cuisine', 'cuisine_types', 'category']));
  const vegRaw = pick(raw, ['is_pure_veg', 'pure_veg', 'isPureVeg', 'veg_only', 'dietary']);
  const jainRaw = pick(raw, ['has_jain_options', 'jain_friendly', 'jain_options', 'is_jain', 'jain_available']);

  return {
    id,
    name,
    city: String(pick(raw, ['city', 'location_city']) ?? '').trim() || 'Unspecified',
    locality: String(pick(raw, ['locality', 'area', 'neighborhood', 'neighbourhood', 'zone']) ?? '').trim(),
    cuisine: cuisines,
    rating: parseNumber(pick(raw, ['rating', 'avg_rating', 'stars'])),
    priceForTwo: parseNumber(pick(raw, ['price_for_two', 'priceForTwo', 'cost_for_two', 'avg_cost_for_two'])),
    deliveryTimeMins: parseNumber(pick(raw, ['delivery_time_mins', 'deliveryTimeMins', 'delivery_time', 'eta_mins'])),
    openTime,
    closeTime,
    isOpenFlag: parseNullableBool(pick(raw, ['is_open', 'isOpen', 'open_now', 'status'])),
    isPureVeg:
      typeof vegRaw === 'string' && vegRaw.toLowerCase().includes('pure')
        ? true
        : parseBool(vegRaw, false),
    hasJainOptions: parseBool(jainRaw, false),
    address: pick<string>(raw, ['address', 'street_address']) ?? null,
    description: pick<string>(raw, ['description', 'summary', 'tagline', 'about']) ?? null,
    raw,
  };
}

function normalizeDish(raw: Record<string, unknown>): Dish | null {
  const id = String(pick(raw, ['dish_id', 'dishId', 'item_id', 'id']) ?? '').trim();
  const restaurantId = String(pick(raw, ['restaurant_id', 'restaurantId', 'rest_id']) ?? '').trim();
  const name = String(pick(raw, ['name', 'dish_name', 'dishName', 'item_name', 'title']) ?? '').trim();
  if (!id || !restaurantId || !name) return null;

  const price = parseNumber(pick(raw, ['price', 'price_inr', 'cost', 'amount'])) ?? 0;
  const vegRaw = pick(raw, ['is_veg', 'isVeg', 'veg', 'diet', 'diet_type', 'food_type', 'veg_non_veg']);
  let isVeg = true;
  if (vegRaw !== undefined) {
    if (typeof vegRaw === 'string') {
      const v = vegRaw.toLowerCase();
      isVeg = !v.includes('non') && !v.includes('meat') && !v.includes('chicken') && !v.includes('egg') && !v.includes('fish') && v !== 'false' && v !== '0';
    } else {
      isVeg = parseBool(vegRaw, true);
    }
  }

  const jainRaw = pick(raw, ['is_jain', 'isJain', 'jain', 'jain_friendly', 'jain_available']);
  const availRaw = pick(raw, ['is_available', 'isAvailable', 'available', 'in_stock', 'stock_status']);
  const spiceRaw = String(pick(raw, ['spice_level', 'spiceLevel', 'spice', 'heat_level']) ?? 'Unspecified').trim();

  return {
    id,
    restaurantId,
    name,
    category: String(pick(raw, ['category', 'course', 'section', 'menu_category']) ?? 'Menu').trim(),
    description: pick<string>(raw, ['description', 'details', 'summary']) ?? null,
    price,
    isVeg,
    isJain: parseBool(jainRaw, false),
    spiceLevel: spiceRaw || 'Unspecified',
    ingredients: parseStringArray(pick(raw, ['ingredients', 'ingredient_list'])),
    allergens: parseStringArray(pick(raw, ['allergens', 'allergen_info', 'allergen_list', 'contains'])),
    isAvailable: availRaw === undefined ? true : parseBool(availRaw, true),
    calories: parseNumber(pick(raw, ['calories', 'kcal', 'energy_kcal'])),
    prepTimeMins: parseNumber(pick(raw, ['prep_time_mins', 'prepTimeMins', 'prep_time'])),
    rating: parseNumber(pick(raw, ['rating', 'avg_rating'])),
    raw,
  };
}

function normalizeIntent(raw: Record<string, unknown>, idx: number): IntentCase | null {
  const utterance = String(
    pick(raw, ['utterance', 'query', 'prompt', 'user_message', 'text', 'example']) ?? ''
  ).trim();
  if (!utterance) return null;
  const id = String(pick(raw, ['id', 'intent_id', 'test_id']) ?? `INT${String(idx + 1).padStart(2, '0')}`).trim();
  const intent = String(pick(raw, ['intent', 'label', 'category', 'name']) ?? 'general').trim();
  const expectedTools = parseStringArray(
    pick(raw, ['expected_tools', 'expectedTools', 'tools', 'tool_calls'])
  );
  const filtersRaw = pick(raw, ['expected_filters', 'expectedFilters', 'filters', 'entities', 'slots']);
  const expectedFilters =
    filtersRaw && typeof filtersRaw === 'object' && !Array.isArray(filtersRaw)
      ? (filtersRaw as Record<string, unknown>)
      : null;

  return {
    id,
    utterance,
    intent,
    expectedTools,
    expectedFilters,
    notes: pick<string>(raw, ['notes', 'description', 'expected_behavior']) ?? null,
  };
}

function unwrapArray(parsed: unknown): Record<string, unknown>[] {
  if (Array.isArray(parsed)) return parsed as Record<string, unknown>[];
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    for (const key of ['data', 'items', 'restaurants', 'dishes', 'intents', 'records', 'cases', 'examples']) {
      if (Array.isArray(obj[key])) return obj[key] as Record<string, unknown>[];
    }
  }
  return [];
}

export async function importDatasetFromZipBuffer(buffer: Buffer, fileName: string): Promise<DatasetInfo> {
  const zip = await JSZip.loadAsync(buffer);
  const entries = Object.keys(zip.files).filter((k) => !zip.files[k].dir && !k.includes('__MACOSX'));
  const filesLoaded: string[] = [];
  const warnings: string[] = [];

  let readmeMarkdown: string | null = null;
  let restaurants: Restaurant[] = [];
  let dishes: Dish[] = [];
  let intents: IntentCase[] = [];

  const findEntry = (matchers: RegExp[]) =>
    entries.find((e) => {
      const base = e.split('/').pop() ?? e;
      return matchers.some((rx) => rx.test(base));
    });

  const readmeEntry = findEntry([/^readme\.md$/i, /^readme\.txt$/i]);
  if (readmeEntry) {
    readmeMarkdown = await zip.files[readmeEntry].async('string');
    filesLoaded.push(readmeEntry);
  }

  // Prefer JSON over CSV when both exist; report both loaded
  const restJson = findEntry([/^restaurants\.json$/i]);
  const restCsv = findEntry([/^restaurants\.csv$/i]);
  if (restJson) {
    const txt = await zip.files[restJson].async('string');
    const arr = unwrapArray(JSON.parse(txt));
    restaurants = arr.map(normalizeRestaurant).filter((x): x is Restaurant => x !== null);
    filesLoaded.push(restJson);
  } else if (restCsv) {
    const txt = await zip.files[restCsv].async('string');
    const arr = parseCsv(txt);
    restaurants = arr.map(normalizeRestaurant).filter((x): x is Restaurant => x !== null);
    filesLoaded.push(restCsv);
  }

  const dishJson = findEntry([/^dishes\.json$/i]);
  const dishCsv = findEntry([/^dishes\.csv$/i]);
  if (dishJson) {
    const txt = await zip.files[dishJson].async('string');
    const arr = unwrapArray(JSON.parse(txt));
    dishes = arr.map(normalizeDish).filter((x): x is Dish => x !== null);
    filesLoaded.push(dishJson);
  } else if (dishCsv) {
    const txt = await zip.files[dishCsv].async('string');
    const arr = parseCsv(txt);
    dishes = arr.map(normalizeDish).filter((x): x is Dish => x !== null);
    filesLoaded.push(dishCsv);
  }

  const intentsJson = findEntry([/^intents\.json$/i]);
  if (intentsJson) {
    const txt = await zip.files[intentsJson].async('string');
    const arr = unwrapArray(JSON.parse(txt));
    intents = arr.map((item, idx) => normalizeIntent(item, idx)).filter((x): x is IntentCase => x !== null);
    filesLoaded.push(intentsJson);
  }

  if (restaurants.length === 0) {
    throw new Error('No valid restaurants found in ZIP (expected restaurants.json or restaurants.csv).');
  }
  if (dishes.length === 0) {
    warnings.push('No valid dishes found in ZIP (expected dishes.json or dishes.csv).');
  }
  if (restaurants.length !== 120) {
    warnings.push(`Imported ${restaurants.length} restaurants (expected 120 for full Twiggy Genie v1 dataset).`);
  }
  if (dishes.length !== 3000) {
    warnings.push(`Imported ${dishes.length} dishes (expected 3,000 for full Twiggy Genie v1 dataset).`);
  }

  // Derive hasJainOptions dynamically from dishes if restaurant field wasn't set
  const jainRestaurantIds = new Set(dishes.filter((d) => d.isJain).map((d) => d.restaurantId));
  for (const r of restaurants) {
    if (!r.hasJainOptions && jainRestaurantIds.has(r.id)) {
      r.hasJainOptions = true;
    }
  }

  const db = getDb();
  return replaceDataset(db, {
    source: 'official_zip',
    sourceLabel: `${fileName} (${restaurants.length} restaurants · ${dishes.length} dishes)`,
    restaurants,
    dishes,
    intents,
    readmeMarkdown,
    filesLoaded,
    warnings,
  });
}

export async function importDatasetFromFiles(
  files: Array<{ originalname: string; buffer: Buffer }>
): Promise<DatasetInfo> {
  let readmeMarkdown: string | null = null;
  let restaurants: Restaurant[] = [];
  let dishes: Dish[] = [];
  let intents: IntentCase[] = [];
  const filesLoaded: string[] = [];
  const warnings: string[] = [];

  for (const f of files) {
    const name = f.originalname.toLowerCase();
    const content = f.buffer.toString('utf8');
    if (name.endsWith('.zip')) {
      return importDatasetFromZipBuffer(f.buffer, f.originalname);
    }
    if (name.includes('readme')) {
      readmeMarkdown = content;
      filesLoaded.push(f.originalname);
    } else if (name.includes('restaurant')) {
      const arr = name.endsWith('.csv') ? parseCsv(content) : unwrapArray(JSON.parse(content));
      restaurants = arr.map(normalizeRestaurant).filter((x): x is Restaurant => x !== null);
      filesLoaded.push(f.originalname);
    } else if (name.includes('dish') || name.includes('menu')) {
      const arr = name.endsWith('.csv') ? parseCsv(content) : unwrapArray(JSON.parse(content));
      dishes = arr.map(normalizeDish).filter((x): x is Dish => x !== null);
      filesLoaded.push(f.originalname);
    } else if (name.includes('intent')) {
      const arr = unwrapArray(JSON.parse(content));
      intents = arr.map((item, idx) => normalizeIntent(item, idx)).filter((x): x is IntentCase => x !== null);
      filesLoaded.push(f.originalname);
    }
  }

  if (restaurants.length === 0) {
    throw new Error('Please include restaurants.json or restaurants.csv (or upload the full dataset .zip).');
  }

  const jainRestaurantIds = new Set(dishes.filter((d) => d.isJain).map((d) => d.restaurantId));
  for (const r of restaurants) {
    if (!r.hasJainOptions && jainRestaurantIds.has(r.id)) {
      r.hasJainOptions = true;
    }
  }

  const db = getDb();
  return replaceDataset(db, {
    source: 'custom_files',
    sourceLabel: `Uploaded files (${restaurants.length} restaurants · ${dishes.length} dishes)`,
    restaurants,
    dishes,
    intents,
    readmeMarkdown,
    filesLoaded,
    warnings,
  });
}
