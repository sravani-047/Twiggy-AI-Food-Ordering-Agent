import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import multer from 'multer';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  addItemToCart,
  clearCart,
  getDishDetails,
  getOrCreateCart,
  getOrderById,
  getRestaurantDetails,
  listIntents,
  listOrders,
  listRestaurants,
  placeOrder,
  removeCartItem,
  searchDishes,
  updateCartItemQuantity,
  updateOrderStatus,
} from './server/commerceService.ts';
import { importDatasetFromFiles, importDatasetFromZipBuffer } from './server/datasetImporter.ts';
import { getDatasetInfo, getDb, resetToSampleDataset } from './server/db.ts';
import { streamGenieChat, type ChatTurnMessage } from './server/genieAgent.ts';
import { executeMcpTool, handleMcpDelete, handleMcpPost, MCP_TOOLS } from './server/mcpServer.ts';
import type { OrderStatus } from './src/shared/types.ts';

const PORT = Number(process.env.PORT || 3000);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

function parseOptionalBool(val: unknown): boolean | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const s = String(val).toLowerCase();
  if (s === 'true' || s === '1') return true;
  if (s === 'false' || s === '0') return false;
  return undefined;
}

function parseOptionalNum(val: unknown): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const n = Number(val);
  return Number.isFinite(n) ? n : undefined;
}

async function startServer() {
  // Initialize SQLite database lazily on boot
  getDb();

  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // ---------- HEALTH ----------
  app.get('/api/health', (_req, res) => {
    const info = getDatasetInfo();
    res.json({
      status: 'ok',
      service: 'twiggy-platform',
      mcpEndpoint: '/mcp',
      commerceApi: '/api/v1',
      dataset: {
        source: info.source,
        restaurants: info.restaurantCount,
        dishes: info.dishCount,
      },
    });
  });

  // ---------- DATASET & IMPORTER ----------
  app.get('/api/dataset', (_req, res) => {
    res.json(getDatasetInfo());
  });

  app.post('/api/dataset/import', upload.array('files', 10), async (req, res) => {
    try {
      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      if (files.length === 0) {
        res.status(400).json({ error: 'Upload a .zip archive or dataset JSON/CSV files.' });
        return;
      }

      const zipFile = files.find((f) => f.originalname.toLowerCase().endsWith('.zip'));
      const info = zipFile
        ? await importDatasetFromZipBuffer(zipFile.buffer, zipFile.originalname)
        : await importDatasetFromFiles(
            files.map((f) => ({ originalname: f.originalname, buffer: f.buffer }))
          );

      res.json({ ok: true, dataset: info });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to import dataset.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/dataset/reset', (_req, res) => {
    const info = resetToSampleDataset();
    res.json({ ok: true, dataset: info });
  });

  app.get('/api/intents', (_req, res) => {
    res.json({ intents: listIntents() });
  });

  // ---------- COMMERCE REST API (/api/v1/*) ----------
  app.get('/api/v1/restaurants', (req, res) => {
    const result = listRestaurants({
      query: req.query.q ? String(req.query.q) : req.query.search ? String(req.query.search) : undefined,
      city: req.query.city ? String(req.query.city) : undefined,
      cuisine: req.query.cuisine ? String(req.query.cuisine) : undefined,
      pureVeg: parseOptionalBool(req.query.pure_veg),
      jainOnly: parseOptionalBool(req.query.jain_only),
      openNow: parseOptionalBool(req.query.open_now),
      minRating: parseOptionalNum(req.query.min_rating),
      limit: parseOptionalNum(req.query.limit) ?? 120,
      offset: parseOptionalNum(req.query.offset) ?? 0,
      atTime: req.query.at_time ? String(req.query.at_time) : undefined,
    });
    res.json(result);
  });

  app.get('/api/v1/restaurants/:id', (req, res) => {
    const rest = getRestaurantDetails(
      req.params.id,
      req.query.at_time ? String(req.query.at_time) : undefined
    );
    if (!rest) {
      res.status(404).json({ error: `Restaurant ${req.params.id} not found.` });
      return;
    }
    res.json(rest);
  });

  app.get('/api/v1/restaurants/:id/status', (req, res) => {
    const rest = getRestaurantDetails(
      req.params.id,
      req.query.at_time ? String(req.query.at_time) : undefined
    );
    if (!rest) {
      res.status(404).json({ error: `Restaurant ${req.params.id} not found.` });
      return;
    }
    res.json({
      restaurantId: rest.id,
      name: rest.name,
      city: rest.city,
      openTime: rest.openTime,
      closeTime: rest.closeTime,
      isOpenNow: rest.isOpenNow,
      reason: rest.openStatusReason,
    });
  });

  app.get('/api/v1/dishes', (req, res) => {
    const rawExcl = req.query.exclude_allergens ? String(req.query.exclude_allergens) : '';
    const excludeAllergens = rawExcl
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const result = searchDishes({
      query: req.query.q ? String(req.query.q) : req.query.search ? String(req.query.search) : undefined,
      restaurantId: req.query.restaurant_id ? String(req.query.restaurant_id) : undefined,
      city: req.query.city ? String(req.query.city) : undefined,
      category: req.query.category ? String(req.query.category) : undefined,
      minPrice: parseOptionalNum(req.query.min_price),
      maxPrice: parseOptionalNum(req.query.max_price),
      isVeg: parseOptionalBool(req.query.is_veg),
      isJain: parseOptionalBool(req.query.is_jain),
      spiceLevel: req.query.spice_level ? String(req.query.spice_level) : undefined,
      availableOnly: parseOptionalBool(req.query.available),
      excludeAllergens: excludeAllergens.length > 0 ? excludeAllergens : undefined,
      includeIngredient: req.query.ingredient ? String(req.query.ingredient) : undefined,
      excludeIngredient: req.query.exclude_ingredient ? String(req.query.exclude_ingredient) : undefined,
      limit: parseOptionalNum(req.query.limit) ?? 60,
      offset: parseOptionalNum(req.query.offset) ?? 0,
    });
    res.json(result);
  });

  app.get('/api/v1/dishes/:id', (req, res) => {
    const dish = getDishDetails(req.params.id);
    if (!dish) {
      res.status(404).json({ error: `Dish ${req.params.id} not found.` });
      return;
    }
    res.json(dish);
  });

  // Carts
  app.post('/api/v1/carts', (req, res) => {
    const userId = String(req.body?.user_id || req.headers['x-twiggy-user'] || 'guest');
    res.status(201).json(getOrCreateCart(userId));
  });

  app.get('/api/v1/carts/:userId', (req, res) => {
    res.json(getOrCreateCart(req.params.userId));
  });

  app.post('/api/v1/carts/:userId/items', (req, res) => {
    const { dish_id, quantity, special_instructions, replace_if_different_restaurant } = req.body ?? {};
    if (!dish_id) {
      res.status(400).json({ error: 'dish_id is required.' });
      return;
    }
    const result = addItemToCart(
      req.params.userId,
      String(dish_id),
      Number(quantity ?? 1),
      special_instructions ? String(special_instructions) : undefined,
      Boolean(replace_if_different_restaurant)
    );
    if (result.error) {
      res.status(result.conflictRestaurant ? 409 : 400).json(result);
      return;
    }
    res.json(result.cart);
  });

  app.patch('/api/v1/carts/:userId/items/:dishId', (req, res) => {
    const qty = Number(req.body?.quantity);
    if (!Number.isFinite(qty)) {
      res.status(400).json({ error: 'Valid numeric quantity is required.' });
      return;
    }
    res.json(updateCartItemQuantity(req.params.userId, req.params.dishId, qty));
  });

  app.delete('/api/v1/carts/:userId/items/:dishId', (req, res) => {
    res.json(removeCartItem(req.params.userId, req.params.dishId));
  });

  app.delete('/api/v1/carts/:userId', (req, res) => {
    res.json(clearCart(req.params.userId));
  });

  // Orders
  app.get('/api/v1/orders', (req, res) => {
    const userId = req.query.user_id ? String(req.query.user_id) : undefined;
    res.json({ orders: listOrders(userId) });
  });

  app.post('/api/v1/orders', (req, res) => {
    const { user_id, delivery_address, payment_method, notes } = req.body ?? {};
    const uid = String(user_id || req.headers['x-twiggy-user'] || 'guest');
    const result = placeOrder(
      uid,
      String(delivery_address ?? ''),
      payment_method ? String(payment_method) : 'UPI',
      notes ? String(notes) : undefined
    );
    if (result.error) {
      res.status(400).json(result);
      return;
    }
    res.status(201).json(result.order);
  });

  app.get('/api/v1/orders/:id', (req, res) => {
    const order = getOrderById(req.params.id);
    if (!order) {
      res.status(404).json({ error: `Order ${req.params.id} not found.` });
      return;
    }
    res.json(order);
  });

  app.patch('/api/v1/orders/:id/status', (req, res) => {
    const status = String(req.body?.status ?? '').toUpperCase() as OrderStatus;
    const allowed: OrderStatus[] = ['CONFIRMED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'];
    if (!allowed.includes(status)) {
      res.status(400).json({ error: `Status must be one of: ${allowed.join(', ')}` });
      return;
    }
    const order = updateOrderStatus(req.params.id, status);
    if (!order) {
      res.status(404).json({ error: `Order ${req.params.id} not found.` });
      return;
    }
    res.json(order);
  });

  app.post('/api/v1/orders/:id/cancel', (req, res) => {
    const order = updateOrderStatus(req.params.id, 'CANCELLED');
    if (!order) {
      res.status(404).json({ error: `Order ${req.params.id} not found.` });
      return;
    }
    res.json(order);
  });

  // ---------- STREAMABLE HTTP MCP SERVER (/mcp) ----------
  app.post('/mcp', handleMcpPost);
  app.delete('/mcp', handleMcpDelete);
  app.get('/api/mcp/tools', (_req, res) => {
    res.json({ endpoint: '/mcp', transport: 'Streamable HTTP (JSON-RPC 2.0)', tools: MCP_TOOLS });
  });
  app.post('/api/mcp/test', async (req, res) => {
    const { toolName, args, userId } = req.body ?? {};
    if (!toolName) {
      res.status(400).json({ error: 'toolName is required' });
      return;
    }
    const started = Date.now();
    const out = await executeMcpTool(String(toolName), (args ?? {}) as Record<string, unknown>, String(userId || 'guest'));
    res.json({ ...out, durationMs: Date.now() - started });
  });

  // ---------- GENIE STREAMING AI ASSISTANT ----------
  app.post('/api/genie/chat', async (req, res) => {
    const { message, history, userId } = req.body ?? {};
    if (!message || typeof message !== 'string') {
      res.status(400).json({ error: 'message is required.' });
      return;
    }
    await streamGenieChat(res, {
      userId: String(userId || req.headers['x-twiggy-user'] || 'guest'),
      message: message.trim(),
      history: Array.isArray(history) ? (history as ChatTurnMessage[]) : [],
      port: PORT,
    });
  });

  // ---------- PYTHON FASTAPI DOWNLOAD ----------
  app.get('/api/export/fastapi', (_req, res) => {
    const filePath = path.resolve(process.cwd(), 'backend/commerce_api.py');
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'FastAPI file not found.' });
      return;
    }
    res.setHeader('Content-Disposition', 'attachment; filename="commerce_api.py"');
    res.setHeader('Content-Type', 'text/x-python; charset=utf-8');
    res.send(fs.readFileSync(filePath, 'utf8'));
  });

  // ---------- VITE DEV / STATIC PROD ----------
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.path.startsWith('/api/') || req.path === '/mcp') {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Twiggy server running on http://0.0.0.0:${PORT}`);
    console.log(`  Commerce API : http://localhost:${PORT}/api/v1`);
    console.log(`  MCP Server   : http://localhost:${PORT}/mcp (Streamable HTTP)`);
    console.log(`  Genie Agent  : http://localhost:${PORT}/api/genie/chat`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Twiggy server:', err);
  process.exit(1);
});
