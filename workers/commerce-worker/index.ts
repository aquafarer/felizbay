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
import { CHECKOUT_CATALOG, commerceProducts, type CheckoutCatalogEntry } from '../../src/data/product-commerce';
import { cartShippingWeightKg, parseShippingRates, quoteShipping } from '../../src/data/product-shipping';
import { classifyReferral } from '../shared/referral';

interface Env {
  DB: D1Database;
  SITE_ORIGIN?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  SHIPPING_RATES_JSON?: string;
  RESEND_API_KEY?: string;
  ORDER_FROM_EMAIL?: string;
  ORDER_FROM_NAME?: string;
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

interface OrderRow {
  id: string;
  order_number: string;
  email: string;
  status: string;
  payment_status: string;
  total_cents: number;
  currency: string;
  cart_id: string | null;
  public_token: string | null;
  metadata_json: string;
  created_at: number;
}

interface OrderItemRow {
  product_name: string;
  product_slug: string;
  sku: string;
  quantity: number;
  unit_amount_cents: number;
  total_cents: number;
  currency: string;
}

interface StripeEvent {
  id?: string;
  type?: string;
  data?: {
    object?: {
      id?: string;
      amount_total?: number;
      currency?: string;
      payment_status?: string;
      client_reference_id?: string;
      metadata?: Record<string, string>;
    };
  };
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
    await cleanupExpiredReservations(db);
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

function cleanText(value: unknown, maxLength = 200): string {
  if (typeof value !== 'string') return '';
  let result = '';
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code >= 32 && code !== 127) result += value[i];
  }
  return result.trim().slice(0, maxLength);
}

function validEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) && value.length <= 200;
}

function validCountry(value: string): boolean {
  return /^[A-Z]{2}$/.test(value);
}

function newOrderNumber(): string {
  const now = new Date();
  const month = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  let suffix = '';
  for (const byte of bytes) suffix += alphabet[byte % alphabet.length];
  return `FB-${month}-${suffix}`;
}

function siteOrigin(request: Request, env: Env): string {
  return (env.SITE_ORIGIN || new URL(request.url).origin).replace(/\/+$/, '');
}

async function isCheckoutRateLimited(db: D1Database, request: Request): Promise<boolean> {
  const windowStart = Math.floor(Date.now() / 1000 / CART_RATE_LIMIT_WINDOW_SECONDS);
  const key = `checkout:${clientIp(request)}:${windowStart}`;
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
    return (row?.count ?? 0) > 20;
  } catch (error) {
    console.error('[commerce] checkout rate limit check failed (allowing):', error);
    return false;
  }
}

interface CheckoutAddress {
  name: string;
  line1: string;
  line2: string;
  city: string;
  region: string;
  postalCode: string;
  countryCode: string;
  phone: string;
}

function readAddress(value: unknown): CheckoutAddress | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const address: CheckoutAddress = {
    name: cleanText(raw.name, 200),
    line1: cleanText(raw.line1, 300),
    line2: cleanText(raw.line2, 300),
    city: cleanText(raw.city, 120),
    region: cleanText(raw.region, 120),
    postalCode: cleanText(raw.postalCode, 40),
    countryCode: cleanText(raw.countryCode, 2).toUpperCase(),
    phone: cleanText(raw.phone, 60),
  };
  if (!address.name || !address.line1 || !address.city || !address.postalCode) return null;
  if (!validCountry(address.countryCode)) return null;
  return address;
}

async function createStripeSession(
  env: Env,
  origin: string,
  orderId: string,
  orderNumber: string,
  token: string,
  email: string,
  cart: CartView,
  shippingCents: number
): Promise<{ id: string; url: string } | null> {
  if (!env.STRIPE_SECRET_KEY) return null;
  const params: Array<[string, string]> = [
    ['mode', 'payment'],
    ['customer_email', email],
    ['client_reference_id', orderId],
    ['metadata[order_id]', orderId],
    ['metadata[order_number]', orderNumber],
    ['payment_intent_data[metadata][order_id]', orderId],
    ['payment_intent_data[metadata][order_number]', orderNumber],
    ['success_url', `${origin}/order-confirmation/?order=${encodeURIComponent(orderNumber)}&token=${token}`],
    ['cancel_url', `${origin}/checkout/?canceled=1`],
  ];
  if (shippingCents > 0) {
    params.push(
      ['shipping_options[0][shipping_rate_data][type]', 'fixed_amount'],
      ['shipping_options[0][shipping_rate_data][fixed_amount][amount]', String(shippingCents)],
      ['shipping_options[0][shipping_rate_data][fixed_amount][currency]', cart.currency.toLowerCase()],
      ['shipping_options[0][shipping_rate_data][display_name]', 'Standard shipping']
    );
  }
  cart.items.forEach((item, index) => {
    params.push(
      [`line_items[${index}][quantity]`, String(item.quantity)],
      [`line_items[${index}][price_data][currency]`, cart.currency.toLowerCase()],
      [`line_items[${index}][price_data][unit_amount]`, String(item.unitAmountCents)],
      [`line_items[${index}][price_data][product_data][name]`, item.name],
      [`line_items[${index}][price_data][product_data][images][0]`, `${origin}${item.image}`]
    );
  });

  const response = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(params).toString(),
  });
  const data = (await response.json().catch(() => null)) as { id?: string; url?: string; error?: unknown } | null;
  if (!response.ok || !data?.id || !data.url) {
    console.error('[commerce] stripe session failed:', data?.error ?? response.status);
    return null;
  }
  return { id: data.id, url: data.url };
}

function quoteForCart(env: Env, countryCode: string, cart: CartView) {
  const weightKg = cartShippingWeightKg(cart.items);
  return quoteShipping({
    countryCode,
    weightKg: weightKg ?? 0,
    subtotalCents: cart.subtotalCents,
    rates: parseShippingRates(env.SHIPPING_RATES_JSON),
  });
}

async function handleShippingQuote(request: Request, env: Env, db: D1Database): Promise<Response> {
  const cors = corsHeaders(request);
  if ((request.method || '').toUpperCase() !== 'POST') {
    return json({ error: 'Method not allowed.' }, 405, { ...cors, Allow: 'POST, OPTIONS' });
  }
  if (!isAllowedOrigin(request, env)) return json({ error: 'Origin not allowed.' }, 403, cors);
  const body = await readJsonBody(request);
  const countryCode = cleanText(body?.countryCode, 2).toUpperCase();
  if (!validCountry(countryCode)) return json({ error: 'A valid country code is required.' }, 400, cors);

  const context = await resolveCart(db, request, false);
  const cart = context ? await buildCartView(db, context.cart) : emptyCart();
  const quote = quoteForCart(env, countryCode, cart);
  return json(
    {
      quote: {
        available: quote.available,
        quoteRequired: quote.quoteRequired,
        amountCents: quote.amountCents,
        currency: cart.currency,
        zone: quote.zone,
        minDays: quote.minDays,
        maxDays: quote.maxDays,
        reason: quote.reason,
      },
      weightKg: cartShippingWeightKg(cart.items),
    },
    200,
    cors
  );
}

interface InventoryReservationRow {
  sku: string;
  quantity: number;
}

async function reserveInventory(db: D1Database, cart: CartView, orderId: string): Promise<boolean> {
  const reserved: InventoryReservationRow[] = [];
  for (const item of cart.items) {
    const product = commerceProducts.find((candidate) => candidate.retailSku === item.sku);
    if (!product || product.inventory.tracked !== true) continue;

    const row = (await db
      .prepare('SELECT quantity_available, quantity_reserved, track_inventory, allow_backorder FROM inventory_item WHERE sku = ?1')
      .bind(item.sku)
      .first()) as
      | { quantity_available: number; quantity_reserved: number; track_inventory: number; allow_backorder: number }
      | null;
    if (!row || row.track_inventory !== 1) continue;

    const result = await db
      .prepare(
        `UPDATE inventory_item SET quantity_reserved = quantity_reserved + ?2, updated_at = unixepoch()
         WHERE sku = ?1 AND (quantity_available - quantity_reserved >= ?2 OR allow_backorder = 1)`
      )
      .bind(item.sku, item.quantity)
      .run();
    if ((result.meta?.changes ?? 0) === 0) {
      await releaseInventoryRows(db, orderId, reserved);
      return false;
    }
    reserved.push({ sku: item.sku, quantity: item.quantity });
    await db
      .prepare(
        `INSERT INTO inventory_reservation (id, sku, order_id, quantity, status, expires_at)
         VALUES (?1, ?2, ?3, ?4, 'held', unixepoch() + 900)`
      )
      .bind(`res_${crypto.randomUUID()}`, item.sku, orderId, item.quantity)
      .run();
  }
  return true;
}

async function releaseInventoryRows(db: D1Database, orderId: string, rows: InventoryReservationRow[]): Promise<void> {
  for (const row of rows) {
    await db
      .prepare(
        `UPDATE inventory_item SET quantity_reserved = MAX(0, quantity_reserved - ?2), updated_at = unixepoch()
         WHERE sku = ?1`
      )
      .bind(row.sku, row.quantity)
      .run();
  }
  await db
    .prepare(`UPDATE inventory_reservation SET status = 'released' WHERE order_id = ?1 AND status = 'held'`)
    .bind(orderId)
    .run();
}

async function releaseOrderInventory(db: D1Database, orderId: string): Promise<void> {
  const rows = (await db
    .prepare(`SELECT sku, quantity FROM inventory_reservation WHERE order_id = ?1 AND status = 'held'`)
    .bind(orderId)
    .all()) as { results?: InventoryReservationRow[] };
  await releaseInventoryRows(db, orderId, rows.results ?? []);
}

async function cleanupExpiredReservations(db: D1Database): Promise<void> {
  try {
    const rows = (await db
      .prepare(`SELECT sku, quantity FROM inventory_reservation WHERE status = 'held' AND expires_at < unixepoch()`)
      .all()) as { results?: InventoryReservationRow[] };
    for (const row of rows.results ?? []) {
      await db
        .prepare(
          `UPDATE inventory_item SET quantity_reserved = MAX(0, quantity_reserved - ?2), updated_at = unixepoch()
           WHERE sku = ?1`
        )
        .bind(row.sku, row.quantity)
        .run();
    }
    await db
      .prepare(`UPDATE inventory_reservation SET status = 'expired' WHERE status = 'held' AND expires_at < unixepoch()`)
      .run();
  } catch (error) {
    console.error('[commerce] reservation cleanup failed:', error);
  }
}

const ANALYTICS_EVENTS = new Set([
  'view_item',
  'view_item_list',
  'select_item',
  'add_to_cart',
  'remove_from_cart',
  'begin_checkout',
  'add_shipping_info',
  'add_payment_info',
  'purchase',
  'generate_lead',
  'advisor_recommendation',
]);

function validSessionId(value: unknown): string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(value) ? value : '';
}

function safeMetadata(value: unknown): string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return '{}';
  const allowed = ['sku', 'status', 'reason', 'source', 'step'];
  const out: Record<string, string> = {};
  const row = value as Record<string, unknown>;
  for (const key of allowed) {
    if (typeof row[key] === 'string') out[key] = row[key].slice(0, 80);
  }
  const serialized = JSON.stringify(out);
  return serialized.length <= 1000 ? serialized : '{}';
}

async function handleAnalyticsSession(request: Request, env: Env, db: D1Database): Promise<Response> {
  const cors = corsHeaders(request);
  if ((request.method || '').toUpperCase() !== 'POST') return json({ error: 'Method not allowed.' }, 405, cors);
  if (!isAllowedOrigin(request, env)) return json({ error: 'Origin not allowed.' }, 403, cors);
  if (await isAnalyticsRateLimited(db, request)) return json({ error: 'Too many analytics requests.' }, 429, cors);
  const body = await readJsonBody(request);
  const id = validSessionId(body?.sessionId);
  if (!id) return json({ error: 'Invalid session id.' }, 400, cors);
  const country = cleanText(body?.countryCode, 2).toUpperCase();
  const locale = cleanText(body?.locale, 8) || 'en';
  const device = ['desktop', 'tablet', 'mobile'].includes(String(body?.deviceType))
    ? String(body?.deviceType)
    : 'unknown';
  const landingPath = cleanText(body?.landingPath, 300).startsWith('/') ? cleanText(body?.landingPath, 300) : '';
  const referrerHost = cleanText(body?.referrerHost, 120);
  const utm = ['source', 'medium', 'campaign', 'content', 'term'].map((key) => cleanText(body?.[`utm_${key}`], 120));
  const referral = classifyReferral({
    referrerHost,
    utmSource: utm[0],
    utmMedium: utm[1],
    utmCampaign: utm[2],
    siteHost: env.SITE_ORIGIN,
  });

  await db
    .prepare(
      `INSERT INTO analytics_session (
        id, locale, country_code, device_type, landing_path, referrer_host,
        utm_source, utm_medium, utm_campaign, utm_content, utm_term,
        referral_channel, ai_platform
      ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
      ON CONFLICT(id) DO UPDATE SET
        last_seen_at = unixepoch(),
        locale = excluded.locale,
        country_code = COALESCE(NULLIF(excluded.country_code, ''), analytics_session.country_code),
        device_type = excluded.device_type,
        landing_path = COALESCE(NULLIF(analytics_session.landing_path, ''), excluded.landing_path),
        referrer_host = COALESCE(NULLIF(analytics_session.referrer_host, ''), excluded.referrer_host),
        utm_source = COALESCE(NULLIF(analytics_session.utm_source, ''), excluded.utm_source),
        utm_medium = COALESCE(NULLIF(analytics_session.utm_medium, ''), excluded.utm_medium),
        utm_campaign = COALESCE(NULLIF(analytics_session.utm_campaign, ''), excluded.utm_campaign),
        utm_content = COALESCE(NULLIF(analytics_session.utm_content, ''), excluded.utm_content),
        utm_term = COALESCE(NULLIF(analytics_session.utm_term, ''), excluded.utm_term),
        referral_channel = COALESCE(NULLIF(analytics_session.referral_channel, ''), excluded.referral_channel),
        ai_platform = COALESCE(NULLIF(analytics_session.ai_platform, ''), excluded.ai_platform)`
    )
    .bind(
      id,
      locale,
      country,
      device,
      landingPath,
      referral.referrerHost,
      ...utm,
      referral.channel,
      referral.aiPlatform || ''
    )
    .run();

  return json({ ok: true }, 200, cors);
}

async function isAnalyticsRateLimited(db: D1Database, request: Request): Promise<boolean> {
  const windowStart = Math.floor(Date.now() / 1000 / CART_RATE_LIMIT_WINDOW_SECONDS);
  const key = `analytics:${clientIp(request)}:${windowStart}`;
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
    return (row?.count ?? 0) > 600;
  } catch {
    return false;
  }
}

async function handleAnalyticsEvent(request: Request, env: Env, db: D1Database): Promise<Response> {
  const cors = corsHeaders(request);
  if ((request.method || '').toUpperCase() !== 'POST') return json({ error: 'Method not allowed.' }, 405, cors);
  if (!isAllowedOrigin(request, env)) return json({ error: 'Origin not allowed.' }, 403, cors);
  if (await isAnalyticsRateLimited(db, request)) return json({ error: 'Too many events.' }, 429, cors);

  const body = await readJsonBody(request);
  const sessionId = validSessionId(body?.sessionId);
  const eventName = cleanText(body?.eventName, 40);
  if (!sessionId || !ANALYTICS_EVENTS.has(eventName)) return json({ error: 'Invalid event.' }, 400, cors);
  const session = await db.prepare('SELECT id FROM analytics_session WHERE id = ?1').bind(sessionId).first();
  if (!session) return json({ error: 'Unknown analytics session.' }, 400, cors);

  const value = Number(body?.valueCents);
  const valueCents = Number.isInteger(value) && value >= 0 ? value : null;
  const currency = cleanText(body?.currency, 3).toUpperCase();
  await db
    .prepare(
      `INSERT INTO analytics_event (session_id, event_name, product_id, sku, order_id, value_cents, currency, locale, metadata_json)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`
    )
    .bind(
      sessionId,
      eventName,
      cleanText(body?.productId, 80) || null,
      cleanText(body?.sku, 64) || null,
      cleanText(body?.orderId, 80) || null,
      valueCents,
      /^[A-Z]{3}$/.test(currency) ? currency : null,
      cleanText(body?.locale, 8) || 'en',
      safeMetadata(body?.metadata)
    )
    .run();
  return json({ ok: true }, 200, cors);
}

async function handleCheckoutSession(request: Request, env: Env, db: D1Database): Promise<Response> {
  const cors = corsHeaders(request);
  if ((request.method || '').toUpperCase() !== 'POST') {
    return json({ error: 'Method not allowed.' }, 405, { ...cors, Allow: 'POST, OPTIONS' });
  }
  if (!isAllowedOrigin(request, env)) return json({ error: 'Origin not allowed.' }, 403, cors);
  if (!env.STRIPE_SECRET_KEY) return json({ error: 'Checkout is not configured.' }, 503, cors);
  if (await isCheckoutRateLimited(db, request)) {
    return json({ error: 'Too many checkout attempts. Try again later.' }, 429, { ...cors, 'Retry-After': '3600' });
  }

  const body = await readJsonBody(request);
  if (!body) return json({ error: 'Invalid JSON body.' }, 400, cors);
  const email = cleanText(body.email, 200).toLowerCase();
  const address = readAddress(body.address);
  if (!validEmail(email)) return json({ error: 'A valid email is required.' }, 400, cors);
  if (!address) return json({ error: 'A complete shipping address is required.' }, 400, cors);

  const context = await resolveCart(db, request, false);
  if (!context) return json({ error: 'Your cart is empty.' }, 400, cors);
  const cart = await buildCartView(db, context.cart);
  if (cart.items.length === 0) return json({ error: 'Your cart is empty.' }, 400, cors);
  const shipping = quoteForCart(env, address.countryCode, cart);
  if (!shipping.available) {
    return json(
      {
        error: 'Shipping for this destination requires a quote before checkout.',
        shippingQuote: {
          quoteRequired: shipping.quoteRequired,
          reason: shipping.reason,
          zone: shipping.zone,
        },
      },
      409,
      cors
    );
  }
  const totalCents = cart.subtotalCents + shipping.amountCents;

  const origin = siteOrigin(request, env);
  const orderId = `ord_${crypto.randomUUID()}`;
  const orderNumber = newOrderNumber();
  const publicToken = randomToken();
  const now = Math.floor(Date.now() / 1000);
  const analyticsSessionId = validSessionId(body.analyticsSessionId);
  const metadata = JSON.stringify({ cartId: context.cart.id, source: 'web', analyticsSessionId });
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO orders (
          id, order_number, email, status, payment_status, fulfillment_status, currency,
          subtotal_cents, shipping_cents, tax_cents, discount_cents, total_cents,
          locale, country_code, metadata_json, cart_id, public_token, created_at, updated_at
        ) VALUES (?1, ?2, ?3, 'pending_payment', 'unpaid', 'unfulfilled', ?4, ?5, ?6, 0, 0, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?13)`
      )
      .bind(
        orderId,
        orderNumber,
        email,
        cart.currency.toUpperCase(),
        cart.subtotalCents,
        shipping.amountCents,
        totalCents,
        cleanText(body.locale, 8) || 'en',
        address.countryCode,
        metadata,
        context.cart.id,
        publicToken,
        now
      ),
    db
      .prepare(
        `INSERT INTO order_address (
          id, order_id, address_type, name, line1, line2, city, region, postal_code, country_code, phone, email
        ) VALUES (?1, ?2, 'shipping', ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`
      )
      .bind(
        `addr_${crypto.randomUUID()}`,
        orderId,
        address.name,
        address.line1,
        address.line2,
        address.city,
        address.region,
        address.postalCode,
        address.countryCode,
        address.phone,
        email
      ),
    ...cart.items.map((item) =>
      db
        .prepare(
          `INSERT INTO order_item (
            id, order_id, product_id, product_slug, product_name, sku,
            quantity, unit_amount_cents, total_cents, currency
          ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`
        )
        .bind(
          `oi_${crypto.randomUUID()}`,
          orderId,
          item.productId,
          item.slug,
          item.name,
          item.sku,
          item.quantity,
          item.unitAmountCents,
          item.lineTotalCents,
          cart.currency.toUpperCase()
        )
    ),
    ...(analyticsSessionId
      ? [
          db
            .prepare(
              `INSERT OR IGNORE INTO order_attribution (order_id, first_touch_event_id, last_touch_event_id, model, source, medium, campaign, referral_channel, ai_platform)
               SELECT ?1,
                 (SELECT MIN(id) FROM analytics_event WHERE session_id = ?2),
                 (SELECT MAX(id) FROM analytics_event WHERE session_id = ?2),
                 'last',
                 CASE WHEN ai_platform <> '' THEN ai_platform ELSE utm_source END,
                 CASE WHEN ai_platform <> '' THEN 'ai_referral' ELSE utm_medium END,
                 utm_campaign,
                 referral_channel,
                 ai_platform
               FROM analytics_session WHERE id = ?2`
            )
            .bind(orderId, analyticsSessionId),
        ]
      : []),
  ];

  try {
    await db.batch(statements);
  } catch (error) {
    console.error('[commerce] order creation failed:', error);
    return json({ error: 'Could not create the order.' }, 500, cors);
  }

  if (!(await reserveInventory(db, cart, orderId))) {
    await db
      .prepare(`UPDATE orders SET status = 'cancelled', payment_status = 'failed', updated_at = unixepoch() WHERE id = ?1`)
      .bind(orderId)
      .run();
    return json({ error: 'One or more items are out of stock.' }, 409, cors);
  }

  const session = await createStripeSession(
    env,
    origin,
    orderId,
    orderNumber,
    publicToken,
    email,
    cart,
    shipping.amountCents
  );
  if (!session) {
    await releaseOrderInventory(db, orderId);
    await db
      .prepare(`UPDATE orders SET status = 'payment_failed', payment_status = 'failed', updated_at = unixepoch() WHERE id = ?1`)
      .bind(orderId)
      .run();
    return json({ error: 'Could not start payment. Please try again.' }, 502, cors);
  }

  await db
    .prepare(
      `INSERT INTO payment (id, order_id, provider, provider_payment_id, status, amount_cents, currency)
       VALUES (?1, ?2, 'stripe', ?3, 'pending', ?4, ?5)`
    )
    .bind(`pay_${crypto.randomUUID()}`, orderId, session.id, totalCents, cart.currency.toUpperCase())
    .run();

  return json({ url: session.url, orderNumber }, 200, { ...cors, 'Set-Cookie': context.setCookie });
}

async function handleOrderLookup(request: Request, env: Env, db: D1Database): Promise<Response> {
  if ((request.method || '').toUpperCase() !== 'GET') return json({ error: 'Method not allowed.' }, 405);
  const url = new URL(request.url);
  const prefix = '/api/orders/';
  const orderNumber = decodeURIComponent(url.pathname.slice(prefix.length)).replace(/\/+$/, '');
  const token = url.searchParams.get('token') || '';
  if (!orderNumber || !token) return json({ error: 'Order not found.' }, 404);

  const order = (await db
    .prepare(
      `SELECT id, order_number, email, status, payment_status, total_cents, currency,
              cart_id, public_token, metadata_json, created_at
       FROM orders WHERE order_number = ?1 AND public_token = ?2`
    )
    .bind(orderNumber, token)
    .first()) as OrderRow | null;
  if (!order) return json({ error: 'Order not found.' }, 404);

  const items = (await db
    .prepare(
      `SELECT product_name, product_slug, sku, quantity, unit_amount_cents, total_cents, currency
       FROM order_item WHERE order_id = ?1 ORDER BY created_at ASC`
    )
    .bind(order.id)
    .all()) as { results?: OrderItemRow[] };

  return json({
    order: {
      number: order.order_number,
      email: order.email,
      status: order.status,
      paymentStatus: order.payment_status,
      totalCents: order.total_cents,
      currency: order.currency,
      createdAt: order.created_at,
      items: (items.results ?? []).map((item) => ({
        name: item.product_name,
        slug: item.product_slug,
        sku: item.sku,
        quantity: item.quantity,
        unitAmountCents: item.unit_amount_cents,
        totalCents: item.total_cents,
        currency: item.currency,
      })),
    },
  });
}

function hexBytes(value: string): Uint8Array | null {
  if (!/^[0-9a-f]{64}$/i.test(value)) return null;
  const bytes = new Uint8Array(value.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(value.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

async function verifyStripeSignature(payload: string, header: string, secret: string): Promise<boolean> {
  const parts = header.split(',').map((part) => part.trim());
  const timestamp = parts.find((part) => part.startsWith('t='))?.slice(2);
  const signatures = parts.filter((part) => part.startsWith('v1=')).map((part) => part.slice(3));
  if (!timestamp || signatures.length === 0) return false;
  const timestampSeconds = Number(timestamp);
  if (!Number.isFinite(timestampSeconds) || Math.abs(Date.now() / 1000 - timestampSeconds) > 300) return false;

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const signed = encoder.encode(`${timestamp}.${payload}`);
  for (const signature of signatures) {
    const bytes = hexBytes(signature);
    if (!bytes) continue;
    if (await crypto.subtle.verify('HMAC', key, bytes, signed)) return true;
  }
  return false;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function sendOrderConfirmation(env: Env, order: OrderRow): Promise<void> {
  if (!env.RESEND_API_KEY || !env.ORDER_FROM_EMAIL) {
    console.warn('[commerce] order confirmation email skipped: RESEND_API_KEY/ORDER_FROM_EMAIL not configured');
    return;
  }
  const items = (await env.DB.prepare(
    `SELECT product_name, sku, quantity, total_cents, currency FROM order_item WHERE order_id = ?1 ORDER BY created_at ASC`
  )
    .bind(order.id)
    .all()) as { results?: Array<{ product_name: string; sku: string; quantity: number; total_cents: number; currency: string }> };

  const rows = (items.results ?? [])
    .map(
      (item) =>
        `<tr><td style="padding:6px 0">${item.product_name} (${item.sku}) × ${item.quantity}</td><td style="padding:6px 0;text-align:right">${(
          item.total_cents / 100
        ).toFixed(2)} ${item.currency}</td></tr>`
    )
    .join('');
  const html = `<div style="font-family:system-ui,sans-serif;max-width:560px;margin:auto">
    <h1 style="font-size:20px">Order confirmed</h1>
    <p>Thank you. We received your payment for order <strong>${order.order_number}</strong>.</p>
    <table style="width:100%;border-collapse:collapse">${rows}</table>
    <p style="margin-top:12px"><strong>Total: ${(order.total_cents / 100).toFixed(2)} ${order.currency}</strong></p>
    <p style="font-size:13px;color:#555">We will send dispatch details once your order ships. Reply to this email for order support.</p>
  </div>`;

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: `${env.ORDER_FROM_NAME || 'Felizbay'} <${env.ORDER_FROM_EMAIL}>`,
        to: order.email,
        subject: `Order ${order.order_number} confirmed — Felizbay`,
        html,
        text: `Order ${order.order_number} confirmed. Total: ${(order.total_cents / 100).toFixed(2)} ${order.currency}.`,
      }),
    });
    if (!response.ok) console.error('[commerce] order confirmation email failed:', response.status);
  } catch (error) {
    console.error('[commerce] order confirmation email request failed:', error);
  }
}

async function handleStripeWebhook(request: Request, env: Env, db: D1Database, ctx?: ExecutionContext): Promise<Response> {
  if ((request.method || '').toUpperCase() !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  if (!env.STRIPE_WEBHOOK_SECRET) return json({ error: 'Webhook is not configured.' }, 503);

  const payload = await request.text();
  if (payload.length > 512 * 1024) return json({ error: 'Payload too large.' }, 413);
  const signature = request.headers.get('Stripe-Signature') || '';
  if (!(await verifyStripeSignature(payload, signature, env.STRIPE_WEBHOOK_SECRET))) {
    return json({ error: 'Invalid signature.' }, 400);
  }

  let event: StripeEvent;
  try {
    event = JSON.parse(payload) as StripeEvent;
  } catch {
    return json({ error: 'Invalid JSON.' }, 400);
  }
  const eventId = event.id || '';
  const eventType = event.type || '';
  if (!eventId || !eventType) return json({ error: 'Invalid event.' }, 400);

  const existing = await db
    .prepare('SELECT id FROM payment_event WHERE provider = ?1 AND provider_event_id = ?2')
    .bind('stripe', eventId)
    .first();
  if (existing) return json({ received: true, duplicate: true });

  const object = event.data?.object ?? {};
  const metadata = object.metadata ?? {};
  const orderId = metadata.order_id || object.client_reference_id || '';
  const order = orderId
    ? ((await db
        .prepare(
          `SELECT id, order_number, email, status, payment_status, total_cents, currency,
                  cart_id, public_token, metadata_json, created_at
           FROM orders WHERE id = ?1`
        )
        .bind(orderId)
        .first()) as OrderRow | null)
    : null;

  const payloadHash = await sha256Hex(payload);
  const eventIdRow = `evt_${crypto.randomUUID()}`;
  const statements: D1PreparedStatement[] = [];
  let eventStatus = 'ignored';
  let processPayment = false;
  let cancelPayment = false;
  let analyticsSessionId = '';
  if (order) {
    try {
      const metadata = JSON.parse(order.metadata_json) as Record<string, unknown>;
      analyticsSessionId = validSessionId(metadata.analyticsSessionId);
    } catch {
      analyticsSessionId = '';
    }
  }
  const wasPaid = order?.payment_status === 'paid';

  if (order && (eventType === 'checkout.session.completed' || eventType === 'payment_intent.succeeded')) {
    const amount = typeof object.amount_total === 'number' ? object.amount_total : order.total_cents;
    const currency = (object.currency || order.currency).toUpperCase();
    if (amount !== order.total_cents || currency !== order.currency) {
      console.error('[commerce] webhook amount mismatch:', { orderId: order.id, amount, currency });
      eventStatus = 'failed';
    } else if (eventType === 'payment_intent.succeeded' || object.payment_status === 'paid' || !object.payment_status) {
      eventStatus = 'processed';
      processPayment = true;
    }
  } else if (order && eventType === 'checkout.session.expired') {
    eventStatus = 'processed';
    cancelPayment = true;
  }

  statements.push(
    db
      .prepare(
        `INSERT INTO payment_event (
          id, provider, provider_event_id, event_type, order_id, amount_cents, currency,
          status, payload_hash, processed_at
        ) VALUES (?1, 'stripe', ?2, ?3, ?4, ?5, ?6, ?7, ?8, unixepoch())`
      )
      .bind(
        eventIdRow,
        eventId,
        eventType,
        order?.id ?? null,
        typeof object.amount_total === 'number' ? object.amount_total : null,
        (object.currency || null)?.toUpperCase() ?? null,
        eventStatus,
        payloadHash
      )
  );

  if (processPayment && order) {
    statements.push(
      db
        .prepare(
          `UPDATE orders SET status = 'paid', payment_status = 'paid', paid_at = unixepoch(), updated_at = unixepoch()
           WHERE id = ?1`
        )
        .bind(order.id),
      db
        .prepare(
          `INSERT INTO payment (id, order_id, provider, provider_payment_id, status, amount_cents, currency)
           VALUES (?1, ?2, 'stripe', ?3, 'paid', ?4, ?5)
           ON CONFLICT(provider, provider_payment_id) DO UPDATE SET status = 'paid', updated_at = unixepoch()`
        )
        .bind(
          `pay_${crypto.randomUUID()}`,
          order.id,
          object.id || eventId,
          order.total_cents,
          order.currency
        )
    );
    if (order.cart_id) {
      statements.push(
        db
          .prepare(`UPDATE cart SET status = 'converted', updated_at = unixepoch() WHERE id = ?1 AND status = 'active'`)
          .bind(order.cart_id)
      );
    }
    statements.push(
      db
        .prepare(
          `UPDATE inventory_item SET
             quantity_available = MAX(0, quantity_available - COALESCE((
               SELECT quantity FROM inventory_reservation
               WHERE order_id = ?1 AND sku = inventory_item.sku AND status = 'held'
             ), 0)),
             quantity_reserved = MAX(0, quantity_reserved - COALESCE((
               SELECT quantity FROM inventory_reservation
               WHERE order_id = ?1 AND sku = inventory_item.sku AND status = 'held'
             ), 0)),
             updated_at = unixepoch()
           WHERE sku IN (SELECT sku FROM inventory_reservation WHERE order_id = ?1 AND status = 'held')`
        )
        .bind(order.id),
      db
        .prepare(`UPDATE inventory_reservation SET status = 'committed', updated_at = unixepoch() WHERE order_id = ?1 AND status = 'held'`)
        .bind(order.id)
    );
    if (analyticsSessionId) {
      statements.push(
        db.prepare(`INSERT OR IGNORE INTO analytics_session (id, locale) VALUES (?1, 'en')`).bind(analyticsSessionId),
        db
          .prepare(
            `INSERT INTO analytics_event (session_id, event_name, order_id, value_cents, currency, locale)
             VALUES (?1, 'purchase', ?2, ?3, ?4, 'en')`
          )
          .bind(analyticsSessionId, order.id, order.total_cents, order.currency)
      );
    }
  }

  if (cancelPayment && order) {
    statements.push(
      db
        .prepare(
          `UPDATE orders SET status = 'cancelled', payment_status = 'failed', updated_at = unixepoch() WHERE id = ?1`
        )
        .bind(order.id),
      db
        .prepare(
          `UPDATE payment SET status = 'failed', updated_at = unixepoch() WHERE order_id = ?1 AND status = 'pending'`
        )
        .bind(order.id),
      db
        .prepare(
          `UPDATE inventory_item SET
             quantity_reserved = MAX(0, quantity_reserved - COALESCE((
               SELECT quantity FROM inventory_reservation
               WHERE order_id = ?1 AND sku = inventory_item.sku AND status = 'held'
             ), 0)),
             updated_at = unixepoch()
           WHERE sku IN (SELECT sku FROM inventory_reservation WHERE order_id = ?1 AND status = 'held')`
        )
        .bind(order.id),
      db
        .prepare(`UPDATE inventory_reservation SET status = 'released', updated_at = unixepoch() WHERE order_id = ?1 AND status = 'held'`)
        .bind(order.id)
    );
  }

  try {
    await db.batch(statements);
  } catch (error) {
    console.error('[commerce] webhook write failed:', error);
    return json({ error: 'Webhook processing failed.' }, 500);
  }

  if (processPayment && order && !wasPaid) {
    if (ctx) ctx.waitUntil(sendOrderConfirmation(env, order));
    else void sendOrderConfirmation(env, order);
  }

  return json({ received: true });
}

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try {
      const path = new URL(request.url).pathname.replace(/\/+$/, '');
      if (path === '/api/cart' || path.startsWith('/api/cart/')) {
        return await handleCart(request, env, env.DB);
      }
      if (path === '/api/checkout/session') {
        return await handleCheckoutSession(request, env, env.DB);
      }
      if (path === '/api/shipping/quote') {
        return await handleShippingQuote(request, env, env.DB);
      }
      if (path === '/api/analytics/session') {
        return await handleAnalyticsSession(request, env, env.DB);
      }
      if (path === '/api/analytics/event') {
        return await handleAnalyticsEvent(request, env, env.DB);
      }
      if (path.startsWith('/api/orders/')) {
        return await handleOrderLookup(request, env, env.DB);
      }
      if (path === '/api/webhooks/payment') {
        return await handleStripeWebhook(request, env, env.DB, ctx);
      }
      return json({ error: 'Not found.' }, 404);
    } catch (error) {
      console.error('[commerce] unhandled error:', error);
      return json({ error: 'Commerce service unavailable.' }, 500);
    }
  },
};

export default worker;
