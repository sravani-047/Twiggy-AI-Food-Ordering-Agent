export type SpiceLevel = 'None' | 'Mild' | 'Medium' | 'Hot' | 'Extra Hot' | string;

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  locality: string;
  cuisine: string[];
  rating: number | null;
  priceForTwo: number | null;
  deliveryTimeMins: number | null;
  openTime: string | null; // "HH:MM"
  closeTime: string | null; // "HH:MM"
  isOpenFlag: boolean | null; // explicit override if dataset supplies boolean
  isPureVeg: boolean;
  hasJainOptions: boolean;
  address: string | null;
  description: string | null;
  raw?: Record<string, unknown>;
}

export interface RestaurantWithStatus extends Restaurant {
  isOpenNow: boolean;
  openStatusReason: string;
  dishCount: number;
}

export interface Dish {
  id: string;
  restaurantId: string;
  restaurantName?: string;
  restaurantCity?: string;
  name: string;
  category: string;
  description: string | null;
  price: number;
  isVeg: boolean;
  isJain: boolean;
  spiceLevel: SpiceLevel;
  ingredients: string[];
  allergens: string[];
  isAvailable: boolean;
  calories: number | null;
  prepTimeMins: number | null;
  rating: number | null;
  raw?: Record<string, unknown>;
}

export interface CartItem {
  dishId: string;
  restaurantId: string;
  restaurantName: string;
  dishName: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  isVeg: boolean;
  isJain: boolean;
  spiceLevel: string;
  isAvailable: boolean;
  allergens: string[];
  specialInstructions: string | null;
}

export interface Cart {
  id: string;
  userId: string;
  restaurantId: string | null;
  restaurantName: string | null;
  items: CartItem[];
  itemCount: number;
  subtotal: number;
  deliveryFee: number;
  tax: number;
  total: number;
  updatedAt: string;
}

export type OrderStatus = 'CONFIRMED' | 'PREPARING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';

export interface OrderItem {
  dishId: string;
  dishName: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  isVeg: boolean;
  isJain: boolean;
}

export interface Order {
  id: string;
  userId: string;
  cartId: string | null;
  restaurantId: string | null;
  restaurantName: string | null;
  items: OrderItem[];
  subtotal: number;
  deliveryFee: number;
  tax: number;
  total: number;
  status: OrderStatus;
  deliveryAddress: string;
  paymentMethod: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IntentCase {
  id: string;
  utterance: string;
  intent: string;
  expectedTools: string[];
  expectedFilters: Record<string, unknown> | null;
  notes: string | null;
}

export interface DatasetInfo {
  source: 'sample_preview' | 'official_zip' | 'custom_files';
  sourceLabel: string;
  importedAt: string;
  restaurantCount: number;
  dishCount: number;
  intentCount: number;
  cities: string[];
  readmeMarkdown: string | null;
  filesLoaded: string[];
  warnings: string[];
}

export interface McpToolTrace {
  id: string;
  name: string;
  args: Record<string, unknown>;
  resultSummary?: string;
  durationMs?: number;
  isError?: boolean;
  rawResult?: unknown;
}

export interface GenieMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  toolTraces?: McpToolTrace[];
  featuredDishes?: Dish[];
  featuredRestaurants?: RestaurantWithStatus[];
  timestamp: string;
  isStreaming?: boolean;
  error?: string;
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}
