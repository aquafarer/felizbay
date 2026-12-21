/**
 * commerce-worker — anonymous shopping cart API.
 *
 * Routes (worker route: felizbay.com/api/cart*):
 *   GET    /api/cart                  read the cart (creates nothing)
 *   POST   /api/cart/items            add SKU (incremental)
 *   PUT    /api/cart/items/:sku       set exact quantity (idempotent)
 *   DELETE /api/cart/items/:sku       remove one item (idempotent)
 *   DELETE /api/cart                  clear all items
 *
 * Prices are always read from src/data/product-commerce.ts; the client amount
 * is never trusted. The cart token lives in an HttpOnly SameSite=Lax cookie.
 */
import { CHECKOUT_CATALOG, type CheckoutCatalogEntry } from '../../src/data/product-commerce';

interface Env {
  DB: D1Database;
  SITE_ORIGIN?: string;
}

const CART_COOKIE = 'fb_cart';
const CART_TTL_SECONDS = 30 * 24 * 60 * 60;
const CART_MAX_ITEMS = 20;
const CART_MAX_QUANTITY = 20;
const CART_RATE_LIMIT_MAX = 120;
const CART_RATE_LIMIT_WINDOW_SECONDS = 3600;
const BODY_MAX_BYTES = 16 * 1024;

interface CartRow {
  id: string;
  token: string;
  currency: string;
  expires_at: number;
  updated_at: number;
}

interface CartItemRow {
  sku: string;
  product_id: string;
  quantity: number;
  unit_amount_cents: number;
  created_at: number;
}

interface CartItemView {
  sku: string;
  productId: string;
  slug: string;
  name: string;
  image: string;
  unitAmountCents: number;
  quantity: number;
  lineTotalCents: number;
}

interface CartView {
  currency: string;
  itemCount: number;
  subtotalCents: number;
  items: CartItemView[];
  updatedAt: number | null;
}

interface CartContext {
  cart: CartRow;
  setCookie: string;
}

const JSON_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...headers } });
}

function emptyCart(): CartView {
  return { currency: 'USD', itemCount: 0, subtotalCents: 0, items: [], updatedAt: null };
}

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function readCartToken(request: Request): string {
  const cookie = request.headers.get('Cookie') || '';
  for (const part of cookie.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() !== CART_COOKIE) continue;
    const value = part.slice(index + 1).trim();
    if (/^[A-Za-z0-9_-]{20,80}$/.test(value)) return value;
  }
  return '';
}

function cartCookie(token: string, request: Request): string {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${CART_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${CART_TTL_SECONDS}${secure}`;
}

function clientIp(request: Request): string {
  return request.headers.get('CF-Connecting-IP') || 'unknown';
}

function normalizeSku(value: unknown): string {
  if (typeof value !== 'string') return '';
  const sku = value.trim();
  return /^FZ-[A-Z0-9-]{3,60}$/.test(sku) ? sku : '';
}

function normalizeQuantity(value: unknown): number | null {
  const quantity = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > CART_MAX_QUANTITY) return null;
  return quantity;
}

function catalogEntry(sku: string): CheckoutCatalogEntry | undefined {
  return CHECKOUT_CATALOG[sku];
}

function isAllowedOrigin(request: Request, env: Env): boolean {
  const origin = request.headers.get('Origin');
  if (!origin) return true;
  const allowed = new Set([
    env.SITE_ORIGIN || 'https://felizbay.com',
    'https://felizbay.com',
    'http://felizbay.com',
    'http://localhost:4321',
    'http://127.0.0.1:4321',
  ]);
  if (allowed.has(origin)) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  return /^https:\/\/[a-z0-9-]+\.felizbay\.pages\.dev$/.test(origin);
}

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('Origin');
  if (!origin) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    Vary: 'Origin',
  };
}

async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  const length = Number(request.headers.get('Content-Length') || 0);
  if (length > BODY_MAX_BYTES) return null;
  if (!(request.headers.get('Content-Type') || '').includes('application/json')) return null;
  try {
    const text = await request.text();
    if (new TextEncoder().encode(text).length > BODY_MAX_BYTES) return null;
    const body: unknown = JSON.parse(text);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    return body as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function isRateLimited(db: D1Database, request: Request): Promise<boolean> {
  const windowStart = Math.floor(Date.now() / 1000 / CART_RATE_LIMIT_WINDOW_SECONDS);
  const key = `cart:${clientIp(request)}:${windowStart}`;
  try {
    await db
      .prepare(
        `INSERT INTO rate_limit (key, count) VALUES (?1, 1)
         ON CONFLICT(key) DO UPDATE SET count = count + 1, updated_at = unixepoch()`
      )
      .bind(key)
      .run();
    const row = (await db.prepare('SELECT count FROM rate_limit WHERE key = ?1').bind(key).first()) as {
      count: number;
    } | null;
    return (row?.count ?? 0) > CART_RATE_LIMIT_MAX;
  } catch (error) {
    console.error('[commerce] rate limit check failed (allowing):', error);
    return false;
  }
}

async function cleanupExpired(db: D1Database): Promise<void> {
  try {
    await db
      .prepare(
        `DELETE FROM cart WHERE status = 'expired' OR (status = 'active' AND expires_at < unixepoch() - 604800)`
      )
      .run();
  } catch (error) {
    console.error('[commerce] cart cleanup failed:', error);
  }
}

async function findCartByToken(db: D1Database, token: string): Promise<CartRow | null> {
  if (!token) return null;
  return (await db
    .prepare(
      `SELECT id, token, currency, expires_at, updated_at FROM cart
       WHERE token = ?1 AND status = 'active' AND expires_at > unixepoch()`
    )
    .bind(token)
    .first()) as CartRow | null;
}

async function createCart(db: D1Database, request: Request): Promise<CartContext> {
  const token = randomToken();
  const id = `cart_${crypto.randomUUID()}`;
  const expiresAt = Math.floor(Date.now() / 1000) + CART_TTL_SECONDS;
  await db
    .prepare(`INSERT INTO cart (id, token, status, currency, expires_at) VALUES (?1, ?2, 'active', 'USD', ?3)`)
    .bind(id, token, expiresAt)
    .run();
  return {
    cart: { id, token, currency: 'USD', expires_at: expiresAt, updated_at: Math.floor(Date.now() / 1000) },
    setCookie: cartCookie(token, request),
  };
}

async function resolveCart(db: D1Database, request: Request, create: boolean): Promise<CartContext | null> {
  const token = readCartToken(request);
  const existing = await findCartByToken(db, token);
  if (existing) return { cart: existing, setCookie: cartCookie(existing.token, request) };
  if (!create) return null;

  if (token) {
    await db.prepare(`UPDATE cart SET status = 'expired', updated_at = unixepoch() WHERE token = ?1`).bind(token).run();
  }
  return createCart(db, request);
}

async function buildCartView(db: D1Database, cart: CartRow): Promise<CartView> {
  const rows = (await db
    .prepare(
      `SELECT sku, product_id, quantity, unit_amount_cents, created_at FROM cart_item
       WHERE cart_id = ?1 ORDER BY created_at ASC`
    )
    .bind(cart.id)
    .all()) as { results?: CartItemRow[] };

  const items: CartItemView[] = [];
  for (const row of rows.results ?? []) {
    const entry = catalogEntry(row.sku);
    if (!entry) {
      await db.prepare('DELETE FROM cart_item WHERE cart_id = ?1 AND sku = ?2').bind(cart.id, row.sku).run();
      continue;
    }
    if (row.unit_amount_cents !== entry.unitAmount) {
      row.unit_amount_cents = entry.unitAmount;
      await db
        .prepare('UPDATE cart_item SET unit_amount_cents = ?3, updated_at = unixepoch() WHERE cart_id = ?1 AND sku = ?2')
        .bind(cart.id, row.sku, entry.unitAmount)
        .run();
    }
    items.push({
      sku: row.sku,
      productId: entry.productId,
      slug: entry.slug,
      name: entry.name,
      image: entry.image,
      unitAmountCents: entry.unitAmount,
      quantity: row.quantity,
      lineTotalCents: entry.unitAmount * row.quantity,
    });
  }

  return {
    currency: cart.currency,
    itemCount: items.reduce((total, item) => total + item.quantity, 0),
    subtotalCents: items.reduce((total, item) => total + item.lineTotalCents, 0),
    items,
    updatedAt: cart.updated_at,
  };
}

function cartResponse(view: CartView, setCookie: string, status = 200, extra: Record<string, string> = {}): Response {
  const headers: Record<string, string> = { ...extra };
  if (setCookie) headers['Set-Cookie'] = setCookie;
  return json({ cart: view }, status, headers);
}

async function addItem(db: D1Database, cart: CartRow, sku: string, quantity: number): Promise<boolean> {
  const entry = catalogEntry(sku);
  if (!entry) return false;
  const count = (await db
    .prepare('SELECT COUNT(*) AS count FROM cart_item WHERE cart_id = ?1')
    .bind(cart.id)
    .first()) as { count: number } | null;
  const existing = (await db
    .prepare('SELECT quantity FROM cart_item WHERE cart_id = ?1 AND sku = ?2')
    .bind(cart.id, sku)
    .first()) as { quantity: number } | null;
  if (!existing && (count?.count ?? 0) >= CART_MAX_ITEMS) return false;

  const id = `ci_${crypto.randomUUID()}`;
  await db
    .prepare(
      `INSERT INTO cart_item (id, cart_id, product_id, sku, quantity, unit_amount_cents, currency)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT(cart_id, sku) DO UPDATE SET
         quantity = MIN(cart_item.quantity + excluded.quantity, ${CART_MAX_QUANTITY}),
         unit_amount_cents = excluded.unit_amount_cents,
         updated_at = unixepoch()`
    )
    .bind(id, cart.id, entry.productId, sku, quantity, entry.unitAmount, cart.currency.toLowerCase())
    .run();
  return true;
}

async function setItemQuantity(db: D1Database, cart: CartRow, sku: string, quantity: number): Promise<void> {
  const entry = catalogEntry(sku);
  if (!entry) return;
  const id = `ci_${crypto.randomUUID()}`;
  await db
    .prepare(
      `INSERT INTO cart_item (id, cart_id, product_id, sku, quantity, unit_amount_cents, currency)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT(cart_id, sku) DO UPDATE SET
         quantity = excluded.quantity,
         unit_amount_cents = excluded.unit_amount_cents,
         updated_at = unixepoch()`
    )
    .bind(id, cart.id, entry.productId, sku, quantity, entry.unitAmount, cart.currency.toLowerCase())
    .run();
}

async function deleteItem(db: D1Database, cart: CartRow, sku: string): Promise<void> {
  await db.prepare('DELETE FROM cart_item WHERE cart_id = ?1 AND sku = ?2').bind(cart.id, sku).run();
}

async function touchCart(db: D1Database, cart: CartRow): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  cart.updated_at = now;
  cart.expires_at = now + CART_TTL_SECONDS;
  await db
    .prepare('UPDATE cart SET expires_at = unixepoch() + ?2, updated_at = unixepoch() WHERE id = ?1')
    .bind(cart.id, CART_TTL_SECONDS)
    .run();
}

async function handleCart(request: Request, env: Env, db: D1Database): Promise<Response> {
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const path = url.pathname.replace(/^\/api\/cart\/?/, '').replace(/\/+$/, '');
  const segments = path ? path.split('/') : [];
  const cors = corsHeaders(request);

  if (method === 'OPTIONS') {
    if (!isAllowedOrigin(request, env)) return new Response(null, { status: 403, headers: cors });
    return new Response(null, {
      status: 204,
      headers: {
        ...cors,
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '86400',
      },
    });
  }

  if (!isAllowedOrigin(request, env)) {
    return json({ error: 'Origin not allowed.' }, 403, cors);
  }

  if (method === 'GET' && segments.length === 0) {
    const context = await resolveCart(db, request, false);
    if (!context) return cartResponse(emptyCart(), '', 200, cors);
    return cartResponse(await buildCartView(db, context.cart), '', 200, cors);
  }

  if (!['POST', 'PUT', 'DELETE'].includes(method)) {
    return json({ error: 'Method not allowed.' }, 405, { ...cors, Allow: 'GET, POST, PUT, DELETE, OPTIONS' });
  }

  if (await isRateLimited(db, request)) {
    return json({ error: 'Too many cart requests. Try again later.' }, 429, { ...cors, 'Retry-After': '3600' });
  }
  if (Math.random() < 0.05) await cleanupExpired(db);

  if (method === 'DELETE' && segments.length === 0) {
    const context = await resolveCart(db, request, false);
    if (!context) return cartResponse(emptyCart(), '', 200, cors);
    await db.prepare('DELETE FROM cart_item WHERE cart_id = ?1').bind(context.cart.id).run();
    await touchCart(db, context.cart);
    return cartResponse(await buildCartView(db, context.cart), '', 200, cors);
  }

  if (method === 'POST' && segments.length === 1 && segments[0] === 'items') {
    const body = await readJsonBody(request);
    if (!body) return json({ error: 'Invalid JSON body.' }, 400, cors);
    const sku = normalizeSku(body.sku);
    if (!sku) return json({ error: 'Invalid SKU.' }, 400, cors);
    if (!catalogEntry(sku)) return json({ error: 'Unknown or unavailable SKU.' }, 400, cors);
    const quantity = body.quantity === undefined ? 1 : normalizeQuantity(body.quantity);
    if (quantity === null) return json({ error: `Quantity must be 1-${CART_MAX_QUANTITY}.` }, 400, cors);

    const context = await resolveCart(db, request, true);
    if (!context) return json({ error: 'Could not create cart.' }, 500, cors);
    const added = await addItem(db, context.cart, sku, quantity);
    if (!added) {
      return json({ error: `Cart is limited to ${CART_MAX_ITEMS} different items.` }, 409, {
        ...cors,
        'Set-Cookie': context.setCookie,
      });
    }
    await touchCart(db, context.cart);
    return cartResponse(await buildCartView(db, context.cart), context.setCookie, 200, cors);
  }

  if ((method === 'PUT' || method === 'DELETE') && segments.length === 2 && segments[0] === 'items') {
    let rawSku: string;
    try {
      rawSku = decodeURIComponent(segments[1]);
    } catch {
      return json({ error: 'Invalid SKU encoding.' }, 400, cors);
    }
    const sku = normalizeSku(rawSku);
    if (!sku) return json({ error: 'Invalid SKU.' }, 400, cors);

    const context = await resolveCart(db, request, method === 'PUT');
    if (!context) return cartResponse(emptyCart(), '', 200, cors);

    if (method === 'DELETE') {
      await deleteItem(db, context.cart, sku);
    } else {
      const body = await readJsonBody(request);
      if (!body) return json({ error: 'Invalid JSON body.' }, 400, cors);
      if (!catalogEntry(sku)) return json({ error: 'Unknown or unavailable SKU.' }, 400, cors);
      const quantity = normalizeQuantity(body.quantity);
      if (quantity === null) return json({ error: `Quantity must be 1-${CART_MAX_QUANTITY}.` }, 400, cors);
      await setItemQuantity(db, context.cart, sku, quantity);
    }
    await touchCart(db, context.cart);
    return cartResponse(await buildCartView(db, context.cart), context.setCookie, 200, cors);
  }

  return json({ error: 'Not found.' }, 404, cors);
}

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await handleCart(request, env, env.DB);
    } catch (error) {
      console.error('[commerce] unhandled error:', error);
      return json({ error: 'Commerce service unavailable.' }, 500);
    }
  },
};

export default worker;
