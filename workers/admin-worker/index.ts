import * as yaml from 'js-yaml';
import { desc, asc, eq, count, and, or, like, sql, gt, gte, isNotNull, type SQL } from 'drizzle-orm';
import { createDb, type DB } from '../shared/client';
import { createAuth, type AuthEnv } from '../shared/auth';
import { assertAdmin, type AdminUser } from '../shared/assert-admin';
import {
  user,
  session as sessionTable,
  inquiry,
  lead,
  leadActivity,
  leadProductInterest,
  leadSource,
  quotation,
  newPost,
  advisorEvent,
  INQUIRY_STATUSES,
  LEAD_STATUSES,
  type InquiryStatus,
  type LeadStatus,
} from '../shared/schema';
import type { News } from '../shared/schema';
import { applyRuleToText, scanFile, shouldScanPath, validateRule, type RefactorRule } from './link-refactor';

interface Env extends AuthEnv {
  GITHUB_TOKEN?: string;
  GITHUB_OWNER?: string;
  GITHUB_REPO?: string;
  DB: D1Database;
  DATA_BUCKET: R2Bucket;
  BETTER_AUTH_URL?: string;
  EMAIL_FROM?: string;
}

const CORS = {
  'Access-Control-Allow-Origin': 'https://felizbay.com',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...CORS } });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS });
    }

    const url = new URL(request.url);
    const path = url.pathname;
    const db = createDb(env.DB);

    try {
      if (path === '/api/health' && request.method === 'GET') {
        return json({ ok: true, service: 'felizbay', timestamp: new Date().toISOString() });
      }

      // better-auth owns all /api/auth/* endpoints (Google OAuth, email/password,
      // sessions, admin plugin). Admin-plugin endpoints are gated so a role
      // tampered in the DB (or stale cookie cache) cannot escalate.
      if (path.startsWith('/api/auth/')) {
        const auth = createAuth(env, db);
        const adminBypass = new Set(['/api/auth/admin/stop-impersonating']);
        if (path.startsWith('/api/auth/admin/') && !adminBypass.has(path)) {
          const admin = await assertAdmin(env, db, request);
          if (!admin) return json({ error: 'Unauthorized' }, 401);
        }
        return auth.handler(request);
      }
      if (path === '/api/account/orders' && request.method === 'GET') {
        return await handleAccountOrders(request, env, db);
      }

      if (path.startsWith('/api/admin/')) {
        const admin = await assertAdmin(env, db, request);
        if (!admin) return json({ error: 'Unauthorized' }, 401);
        return await handleAdmin(request, env, path, admin, db);
      }
      return json({ error: 'Not found' }, 404);
    } catch (e) {
      return json({ error: e instanceof Error ? e.message : 'Internal error' }, 500);
    }
  },
};

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return part.slice(eq + 1).trim();
      }
    }
  }
  return null;
}

function isInternalRef(ref: string): boolean {
  if (!ref) return false;
  if (ref.startsWith('/') && !ref.startsWith('//')) return true;
  return /^https?:\/\/(www\.)?Felizbay\.com\//i.test(ref);
}

interface AccountOrderRow {
  id: string;
  order_number: string;
  status: string;
  payment_status: string;
  total_cents: number;
  currency: string;
  created_at: number;
}

async function handleAccountOrders(request: Request, env: Env, db: DB): Promise<Response> {
  const auth = createAuth(env, db);
  const session = await auth.api.getSession({
    headers: request.headers,
    query: { disableCookieCache: true },
  });
  if (!session?.user?.email) return json({ error: 'Unauthorized' }, 401);

  const result = await env.DB.prepare(
    `SELECT id, order_number, status, payment_status, total_cents, currency, created_at
     FROM orders WHERE lower(email) = lower(?1) ORDER BY created_at DESC LIMIT 50`
  )
    .bind(session.user.email)
    .all();
  const orders = (result.results ?? []) as AccountOrderRow[];
  const items = new Map<string, Array<{ name: string; sku: string; quantity: number; totalCents: number; currency: string }>>();

  if (orders.length > 0) {
    const placeholders = orders.map((_, index) => `?${index + 1}`).join(',');
    const itemRows = await env.DB.prepare(
      `SELECT order_id, product_name, sku, quantity, total_cents, currency
       FROM order_item WHERE order_id IN (${placeholders}) ORDER BY created_at ASC`
    )
      .bind(...orders.map((order) => order.id))
      .all();
    for (const row of (itemRows.results ?? []) as Array<{
      order_id: string;
      product_name: string;
      sku: string;
      quantity: number;
      total_cents: number;
      currency: string;
    }>) {
      const list = items.get(row.order_id) ?? [];
      list.push({
        name: row.product_name,
        sku: row.sku,
        quantity: row.quantity,
        totalCents: row.total_cents,
        currency: row.currency,
      });
      items.set(row.order_id, list);
    }
  }

  return json({
    orders: orders.map((order) => ({
      number: order.order_number,
      status: order.status,
      paymentStatus: order.payment_status,
      totalCents: order.total_cents,
      currency: order.currency,
      createdAt: new Date(order.created_at * 1000).toISOString(),
      items: items.get(order.id) ?? [],
    })),
  });
}
async function handleAdmin(request: Request, env: Env, path: string, admin: AdminUser, db: DB): Promise<Response> {
  // ---- DB-backed admin surface (better-auth users + D1 inquiries) ----
  if (path === '/api/admin/me' && request.method === 'GET') {
    return json({ user: admin });
  }

  if (path === '/api/admin/stats' && request.method === 'GET') {
    const now = new Date();
    const [userCount, activeRows, inquiryCount, newInquiryCount] = await Promise.all([
      db.select({ c: count() }).from(user),
      db.select({ userId: sessionTable.userId }).from(sessionTable).where(gt(sessionTable.expiresAt, now)),
      db.select({ c: count() }).from(inquiry),
      db.select({ c: count() }).from(inquiry).where(eq(inquiry.status, 'new')),
    ]);
    return json({
      totalUsers: userCount[0].c,
      activeUsers: new Set(activeRows.map((r) => r.userId)).size,
      totalInquiries: inquiryCount[0].c,
      newInquiries: newInquiryCount[0].c,
    });
  }

  if (path === '/api/admin/users' && request.method === 'GET') {
    const q = urlParam(request, 'q') ?? undefined;
    const page = Math.max(0, Number(urlParam(request, 'page') || 0) || 0);
    const pageSize = Math.min(100, Math.max(1, Number(urlParam(request, 'pageSize') || 20) || 20));
    const sortBy = urlParam(request, 'sortBy') || 'createdAt';
    const sortDir = urlParam(request, 'sortDir') === 'asc' ? 'asc' : 'desc';
    return json(await listUsers(db, { q, page, pageSize, sortBy, sortDir }));
  }

  if (path === '/api/admin/inquiries' && request.method === 'GET') {
    const page = Math.max(0, Number(urlParam(request, 'page') || 0) || 0);
    const pageSize = Math.min(200, Math.max(1, Number(urlParam(request, 'pageSize') || 30) || 30));
    const status = urlParam(request, 'status') || undefined;
    return json(await listInquiries(db, { page, pageSize, status }));
  }

  if (path === '/api/admin/inquiries/status' && request.method === 'POST') {
    const { id, status } = (await request.json()) as { id?: string; status?: string };
    if (!id || !INQUIRY_STATUSES.includes(status as InquiryStatus)) {
      return json({ error: 'Invalid status' }, 400);
    }
    await db.update(inquiry).set({ status }).where(eq(inquiry.id, id));
    return json({ success: true });
  }

  if (path === '/api/admin/inquiries.csv' && request.method === 'GET') {
    return await exportInquiriesCsv(db);
  }

  // ---- B2B CRM (lead, activity, product interest, quotation) ----
  if (path === '/api/admin/leads' && request.method === 'GET') {
    const page = Math.max(0, Number(urlParam(request, 'page') || 0) || 0);
    const pageSize = Math.min(200, Math.max(1, Number(urlParam(request, 'pageSize') || 30) || 30));
    const status = urlParam(request, 'status') || '';
    const q = (urlParam(request, 'q') || '').trim().slice(0, 100);
    const conditions: SQL[] = [];
    if (status && LEAD_STATUSES.includes(status as LeadStatus)) conditions.push(eq(lead.status, status));
    if (q) {
      const needle = `%${q}%`;
      conditions.push(or(like(lead.email, needle), like(lead.name, needle), like(lead.company, needle), like(lead.rfqNumber, needle)));
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [rows, [{ c: total }]] = await Promise.all([
      db
        .select()
        .from(lead)
        .where(where)
        .orderBy(desc(lead.createdAt))
        .limit(pageSize)
        .offset(page * pageSize),
      db.select({ c: count() }).from(lead).where(where),
    ]);
    return json({ rows, total: Number(total), status: status || 'all' });
  }

  if (path === '/api/admin/leads/detail' && request.method === 'GET') {
    const id = urlParam(request, 'id') || '';
    if (!id) return json({ error: 'Missing id' }, 400);
    const [rows, activities, interests, sources, quotations] = await Promise.all([
      db.select().from(lead).where(eq(lead.id, id)).limit(1),
      db.select().from(leadActivity).where(eq(leadActivity.leadId, id)).orderBy(desc(leadActivity.createdAt)).limit(100),
      db.select().from(leadProductInterest).where(eq(leadProductInterest.leadId, id)),
      db.select().from(leadSource).where(eq(leadSource.leadId, id)),
      db.select().from(quotation).where(eq(quotation.leadId, id)).orderBy(desc(quotation.createdAt)),
    ]);
    if (!rows[0]) return json({ error: 'Not found' }, 404);
    return json({ lead: rows[0], activities, interests, sources, quotations });
  }

  if (path === '/api/admin/leads/status' && request.method === 'POST') {
    const { id, status } = (await request.json()) as { id?: string; status?: string };
    if (!id || !LEAD_STATUSES.includes(status as LeadStatus)) return json({ error: 'Invalid status' }, 400);
    await db.update(lead).set({ status, updatedAt: new Date() }).where(eq(lead.id, id));
    await db.insert(leadActivity).values({
      id: crypto.randomUUID(),
      leadId: id,
      activityType: 'status_change',
      body: `Status changed to ${status}.`,
      actor: admin.email,
      createdAt: new Date(),
    });
    return json({ success: true });
  }

  if (path === '/api/admin/leads/activity' && request.method === 'POST') {
    const body = (await request.json()) as { leadId?: string; type?: string; body?: string };
    const allowed = ['note', 'email', 'call'];
    if (!body.leadId || !body.type || !allowed.includes(body.type)) return json({ error: 'Invalid activity' }, 400);
    const text = String(body.body || '').slice(0, 4000);
    await db.insert(leadActivity).values({
      id: crypto.randomUUID(),
      leadId: body.leadId,
      activityType: body.type,
      body: text,
      actor: admin.email,
      createdAt: new Date(),
    });
    return json({ success: true });
  }

  if (path === '/api/admin/leads/quotation' && request.method === 'POST') {
    const body = (await request.json()) as {
      leadId?: string;
      totalCents?: number;
      currency?: string;
      validUntil?: string;
      notes?: string;
    };
    const totalCents = Number(body.totalCents);
    const currency = String(body.currency || 'USD')
      .toUpperCase()
      .slice(0, 3);
    if (!body.leadId || !Number.isInteger(totalCents) || totalCents < 0 || !/^[A-Z]{3}$/.test(currency)) {
      return json({ error: 'Invalid quotation' }, 400);
    }
    const existing = await db.select({ c: count() }).from(quotation);
    const quoteNumber = `QT-${new Date().getUTCFullYear()}${String(new Date().getUTCMonth() + 1).padStart(2, '0')}-${String(
      Number(existing[0].c) + 1
    ).padStart(4, '0')}`;
    await db.insert(quotation).values({
      id: crypto.randomUUID(),
      leadId: body.leadId,
      quoteNumber,
      status: 'draft',
      currency,
      totalCents,
      validUntil: String(body.validUntil || '').slice(0, 40),
      notes: String(body.notes || '').slice(0, 4000),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await db.update(lead).set({ status: 'quoted', updatedAt: new Date() }).where(eq(lead.id, body.leadId));
    await db.insert(leadActivity).values({
      id: crypto.randomUUID(),
      leadId: body.leadId,
      activityType: 'quotation',
      body: `${quoteNumber} created for ${(totalCents / 100).toFixed(2)} ${currency}.`,
      actor: admin.email,
      createdAt: new Date(),
    });
    return json({ success: true, quoteNumber });
  }

  if (path === '/api/admin/leads.csv' && request.method === 'GET') {
    return await exportLeadsCsv(db);
  }

  // ---- Pool Advisor GEO KPI (advisor_event, migration 0005) ----
  if (path === '/api/admin/advisor-stats' && request.method === 'GET') {
    const days = Math.min(180, Math.max(1, Number(urlParam(request, 'days') || 30) || 30));
    const since = new Date(Date.now() - days * 86400000);
    const [byType, topProducts, topNoMatch] = await Promise.all([
      db
        .select({ t: advisorEvent.eventType, c: count() })
        .from(advisorEvent)
        .where(gte(advisorEvent.createdAt, since))
        .groupBy(advisorEvent.eventType),
      db
        .select({ slug: advisorEvent.productSlug, c: count() })
        .from(advisorEvent)
        .where(
          and(
            eq(advisorEvent.eventType, 'result_click'),
            gte(advisorEvent.createdAt, since),
            isNotNull(advisorEvent.productSlug)
          )
        )
        .groupBy(advisorEvent.productSlug)
        .orderBy(sql`count(*) desc`)
        .limit(10),
      db
        .select({ answers: advisorEvent.answers, c: count() })
        .from(advisorEvent)
        .where(and(eq(advisorEvent.eventType, 'no_match'), gte(advisorEvent.createdAt, since)))
        .groupBy(advisorEvent.answers)
        .orderBy(sql`count(*) desc`)
        .limit(10),
    ]);
    return json({ days, byType, topProducts, topNoMatch });
  }

  // Stream a submitted inquiry attachment from R2. R2 objects are not public —
  // this is the read side for admins (the /api/admin/* prefix already gates it).
  if (path === '/api/admin/inquiries/file' && request.method === 'GET') {
    const id = urlParam(request, 'id') || '';
    if (!id) return json({ error: 'Missing id' }, 400);
    const rows = await db.select({ logoKey: inquiry.logoKey }).from(inquiry).where(eq(inquiry.id, id)).limit(1);
    const key = rows[0]?.logoKey || '';
    if (!key) return json({ error: 'Not found' }, 404);
    const object = await env.DATA_BUCKET.get(key);
    if (!object) return json({ error: 'Not found' }, 404);
    // Uploaded attachments are raw user content: sandbox the response so an
    // opened-as-document SVG (or other type) can never execute script, and
    // force download for everything that is not an image.
    const headers = new Headers();
    headers.set('Content-Type', object.httpMetadata?.contentType || 'application/octet-stream');
    headers.set('ETag', object.httpEtag);
    headers.set('Cache-Control', 'private, max-age=60');
    headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
    headers.set('X-Content-Type-Options', 'nosniff');
    const ext = key.split('.').pop() || '';
    const filename = ext ? `inquiry-${id}.${ext}` : `inquiry-${id}`;
    const inline = (object.httpMetadata?.contentType || '').startsWith('image/') ? 'inline' : 'attachment';
    headers.set('Content-Disposition', `${inline}; filename="${filename}"`);
    return new Response(object.body, { status: 200, headers });
  }

  // ---- Marketing attribution dashboard ----
  if (path === '/api/admin/marketing/stats' && request.method === 'GET') {
    const days = Math.min(180, Math.max(1, Number(urlParam(request, 'days') || 30) || 30));
    const since = Math.floor(Date.now() / 1000) - days * 86400;
    const [
      orders,
      leads,
      topProducts,
      sources,
      events,
      aiSessions,
      aiLeads,
      aiOrders,
      aiLandingSessions,
      aiLandingOrders,
    ] = await Promise.all([
      env.DB.prepare(
        `SELECT COUNT(*) AS orders, COALESCE(SUM(total_cents), 0) AS revenue_cents
         FROM orders WHERE payment_status = 'paid' AND created_at >= ?1`
      )
        .bind(since)
        .all(),
      env.DB.prepare(`SELECT status, COUNT(*) AS count FROM lead GROUP BY status`).all(),
      env.DB.prepare(
        `SELECT oi.sku, oi.product_name, SUM(oi.quantity) AS units, SUM(oi.total_cents) AS revenue_cents
         FROM order_item oi JOIN orders o ON o.id = oi.order_id
         WHERE o.payment_status = 'paid' AND o.created_at >= ?1
         GROUP BY oi.sku ORDER BY revenue_cents DESC LIMIT 10`
      )
        .bind(since)
        .all(),
      env.DB.prepare(
        `SELECT COALESCE(NULLIF(oa.source, ''), 'direct') AS source,
                COALESCE(NULLIF(oa.medium, ''), 'none') AS medium,
                COALESCE(NULLIF(oa.campaign, ''), '') AS campaign,
                COUNT(*) AS orders, COALESCE(SUM(o.total_cents), 0) AS revenue_cents
         FROM order_attribution oa JOIN orders o ON o.id = oa.order_id
         WHERE o.payment_status = 'paid' AND o.created_at >= ?1
         GROUP BY source, medium, campaign ORDER BY revenue_cents DESC LIMIT 20`
      )
        .bind(since)
        .all(),
      env.DB.prepare(
        `SELECT COUNT(*) AS count FROM analytics_event WHERE event_name = 'purchase' AND created_at >= ?1`
      )
        .bind(since)
        .all(),
      env.DB.prepare(
        `SELECT COALESCE(NULLIF(ai_platform, ''), 'other_ai') AS platform, COUNT(*) AS sessions
         FROM analytics_session
         WHERE ai_platform <> '' AND first_seen_at >= ?1
         GROUP BY COALESCE(NULLIF(ai_platform, ''), 'other_ai')`
      )
        .bind(since)
        .all(),
      env.DB.prepare(
        `SELECT COALESCE(NULLIF(s.ai_platform, ''), 'other_ai') AS platform, COUNT(DISTINCT s.id) AS lead_sessions
         FROM analytics_session s JOIN analytics_event e ON e.session_id = s.id
         WHERE s.ai_platform <> '' AND e.event_name = 'generate_lead' AND e.created_at >= ?1
         GROUP BY COALESCE(NULLIF(s.ai_platform, ''), 'other_ai')`
      )
        .bind(since)
        .all(),
      env.DB.prepare(
        `SELECT COALESCE(NULLIF(oa.ai_platform, ''), 'other_ai') AS platform,
                COUNT(*) AS orders, COALESCE(SUM(o.total_cents), 0) AS revenue_cents
         FROM order_attribution oa JOIN orders o ON o.id = oa.order_id
         WHERE o.payment_status = 'paid' AND o.created_at >= ?1 AND oa.ai_platform <> ''
         GROUP BY COALESCE(NULLIF(oa.ai_platform, ''), 'other_ai')`
      )
        .bind(since)
        .all(),
      env.DB.prepare(
        `SELECT s.landing_path AS landing_path, COUNT(*) AS sessions
         FROM analytics_session s
         WHERE s.ai_platform <> '' AND s.first_seen_at >= ?1
         GROUP BY s.landing_path ORDER BY sessions DESC LIMIT 20`
      )
        .bind(since)
        .all(),
      env.DB.prepare(
        `SELECT s.landing_path AS landing_path, COUNT(*) AS orders, COALESCE(SUM(o.total_cents), 0) AS revenue_cents
         FROM order_attribution oa
         JOIN orders o ON o.id = oa.order_id
         JOIN analytics_event e ON e.id = oa.last_touch_event_id
         JOIN analytics_session s ON s.id = e.session_id
         WHERE o.payment_status = 'paid' AND o.created_at >= ?1 AND oa.ai_platform <> ''
         GROUP BY s.landing_path`
      )
        .bind(since)
        .all(),
    ]);
    const orderRow = (orders.results?.[0] ?? {}) as { orders?: number; revenue_cents?: number };
    const revenueCents = Number(orderRow.revenue_cents ?? 0);
    const orderCount = Number(orderRow.orders ?? 0);
    type AiRow = {
      platform?: string;
      landing_path?: string;
      sessions?: number;
      lead_sessions?: number;
      orders?: number;
      revenue_cents?: number;
    };
    const aiMap = new Map<string, { platform: string; sessions: number; leadSessions: number; orders: number; revenueCents: number }>();
    const aiEntry = (platform: string) => {
      let entry = aiMap.get(platform);
      if (!entry) {
        entry = { platform, sessions: 0, leadSessions: 0, orders: 0, revenueCents: 0 };
        aiMap.set(platform, entry);
      }
      return entry;
    };
    for (const row of (aiSessions.results ?? []) as AiRow[]) {
      const entry = aiEntry(String(row.platform || 'other_ai'));
      entry.sessions = Number(row.sessions ?? 0);
    }
    for (const row of (aiLeads.results ?? []) as AiRow[]) {
      const entry = aiEntry(String(row.platform || 'other_ai'));
      entry.leadSessions = Number(row.lead_sessions ?? 0);
    }
    for (const row of (aiOrders.results ?? []) as AiRow[]) {
      const entry = aiEntry(String(row.platform || 'other_ai'));
      entry.orders = Number(row.orders ?? 0);
      entry.revenueCents = Number(row.revenue_cents ?? 0);
    }
    const aiByPlatform = Array.from(aiMap.values())
      .map((entry) => ({
        ...entry,
        leadRate: entry.sessions > 0 ? Number(((entry.leadSessions / entry.sessions) * 100).toFixed(1)) : null,
        orderRate: entry.sessions > 0 ? Number(((entry.orders / entry.sessions) * 100).toFixed(1)) : null,
      }))
      .sort((a, b) => b.sessions - a.sessions || b.orders - a.orders);
    const aiTotals = aiByPlatform.reduce(
      (acc, entry) => ({
        sessions: acc.sessions + entry.sessions,
        leadSessions: acc.leadSessions + entry.leadSessions,
        orders: acc.orders + entry.orders,
        revenueCents: acc.revenueCents + entry.revenueCents,
      }),
      { sessions: 0, leadSessions: 0, orders: 0, revenueCents: 0 }
    );
    const landingMap = new Map<string, { landingPath: string; sessions: number; orders: number; revenueCents: number }>();
    const landingEntry = (landingPath: string) => {
      let entry = landingMap.get(landingPath);
      if (!entry) {
        entry = { landingPath, sessions: 0, orders: 0, revenueCents: 0 };
        landingMap.set(landingPath, entry);
      }
      return entry;
    };
    for (const row of (aiLandingSessions.results ?? []) as AiRow[]) {
      const entry = landingEntry(String(row.landing_path || '/'));
      entry.sessions = Number(row.sessions ?? 0);
    }
    for (const row of (aiLandingOrders.results ?? []) as AiRow[]) {
      const entry = landingEntry(String(row.landing_path || '/'));
      entry.orders = Number(row.orders ?? 0);
      entry.revenueCents = Number(row.revenue_cents ?? 0);
    }
    const aiLandingPages = Array.from(landingMap.values()).sort(
      (a, b) => b.sessions - a.sessions || b.orders - a.orders
    );
    return json({
      windowDays: days,
      orders: orderCount,
      revenueCents,
      aovCents: orderCount > 0 ? Math.round(revenueCents / orderCount) : 0,
      purchaseEvents: Number((events.results?.[0] as { count?: number } | undefined)?.count ?? 0),
      leads: leads.results ?? [],
      topProducts: topProducts.results ?? [],
      sources: sources.results ?? [],
      aiReferrals: {
        ...aiTotals,
        leadRate: aiTotals.sessions > 0 ? Number(((aiTotals.leadSessions / aiTotals.sessions) * 100).toFixed(1)) : null,
        orderRate: aiTotals.sessions > 0 ? Number(((aiTotals.orders / aiTotals.sessions) * 100).toFixed(1)) : null,
        byPlatform: aiByPlatform,
        landingPages: aiLandingPages,
      },
    });
  }

  if (path === '/api/admin/marketing/attribution' && request.method === 'GET') {
    const days = Math.min(180, Math.max(1, Number(urlParam(request, 'days') || 90) || 90));
    const since = Math.floor(Date.now() / 1000) - days * 86400;
    const rows = await env.DB.prepare(
      `SELECT COALESCE(NULLIF(source, ''), 'direct') AS source,
              COALESCE(NULLIF(medium, ''), 'none') AS medium,
              campaign, model, COUNT(*) AS orders
       FROM order_attribution oa JOIN orders o ON o.id = oa.order_id
       WHERE o.payment_status = 'paid' AND o.created_at >= ?1
       GROUP BY source, medium, campaign, model ORDER BY orders DESC LIMIT 100`
    )
      .bind(since)
      .all();
    return json({ windowDays: days, rows: rows.results ?? [] });
  }

  // ---- News (D1) ----
  if (path === '/api/admin/news' && request.method === 'GET') {
    return await listNews(request, db);
  }
  if (path === '/api/admin/news/read' && request.method === 'GET') {
    return await getNews(request, db);
  }
  if (path === '/api/admin/news' && request.method === 'POST') {
    return await createNews(request, db);
  }
  if (path === '/api/admin/news/update' && request.method === 'POST') {
    return await updateNews(request, db);
  }
  if (path === '/api/admin/news/delete' && request.method === 'POST') {
    return await deleteNews(request, db);
  }

  // ---- GitHub-backed CMS endpoints (unchanged) ----
  // Token priority: per-user cookie (set via /api/admin/save-token) > worker env.
  const cookieToken = readCookie(request, 'ks-gh-token');
  const token = cookieToken || env.GITHUB_TOKEN || '';
  if (!token) return json({ error: 'GitHub token not configured' }, 500);

  const owner = env.GITHUB_OWNER || 'Felizbay';
  const repo = env.GITHUB_REPO || 'official';
  const api = `https://api.github.com/repos/${owner}/${repo}`;

  if (path === '/api/admin/pages' && request.method === 'POST') {
    const { slug, label, path: pagePath, permalink, sections } = (await request.json()) as any;
    if (!slug || !/^[a-z][a-z0-9_-]*$/.test(String(slug))) return json({ error: 'Invalid slug' }, 400);
    if (!label) return json({ error: 'label is required' }, 400);
    const s = String(slug);
    const safeLabel = String(label).trim();
    const safePath = String(pagePath || permalink || '/' + s).trim() || '/' + s;
    const safeSections = Array.isArray(sections) ? sections : [];

    const branch = 'draft';
    const ensured = await ensureBranch(token, owner, repo, branch);
    if (!ensured.ok) return json({ error: ensured.error || 'Branch error' }, 500);

    const ghHeaders = { Authorization: `Bearer ${token}`, 'User-Agent': 'felizbay-admin' };

    const pageFile = `src/data/pages/${s}.yaml`;
    const pageYaml = `# ${safeLabel}\n\nhero:\n  title: ${safeLabel}\n  subtitle: ''\n  image: ''\n`;
    const putPage = await fetch(`${api}/contents/${pageFile}`, {
      method: 'PUT',
      headers: { ...ghHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: `Create page: ${safeLabel}`, content: b64encode(pageYaml), branch }),
    });
    if (!putPage.ok) {
      const txt = await putPage.text();
      return json({ error: `Failed to create page file: ${txt.slice(0, 300)}` }, putPage.status);
    }

    const pagesListPath = 'src/data/site/pages.yaml';
    const listRes = await fetch(`${api}/contents/${pagesListPath}?ref=${branch}`, { headers: ghHeaders });
    if (listRes.ok) {
      const listData = (await listRes.json()) as any;
      if (listData.content && listData.encoding === 'base64') {
        const decoded = b64decode(listData.content);
        const entry = {
          slug: s,
          label: safeLabel,
          path: safePath,
          permalink: safePath,
          file: pageFile,
          sections: safeSections.map((sec: any) => ({
            key: sec.key,
            type: sec.type,
            label: sec.label || sec.key,
          })),
        };
        let parsed: any[] = [];
        try {
          const loaded = yaml.load(decoded);
          if (Array.isArray(loaded)) parsed = loaded;
        } catch {
          /* keep empty list */
        }
        if (!parsed.some((p) => p?.slug === s)) parsed.push(entry);
        const newYaml = yaml.dump(parsed, { lineWidth: -1, noRefs: true, sortKeys: false });
        await fetch(`${api}/contents/${pagesListPath}`, {
          method: 'PUT',
          headers: { ...ghHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: `Register page: ${safeLabel}`,
            content: b64encode(newYaml),
            sha: listData.sha,
            branch,
          }),
        });
      }
    }

    return json({ success: true, slug: s });
  }

  if (path === '/api/admin/refactor/scan' && request.method === 'POST') {
    const rule: RefactorRule = (await request.json()) as RefactorRule;
    const ruleError = validateRule(rule);
    if (ruleError) return json({ error: ruleError }, 400);

    const branch = 'draft';
    const ensured = await ensureBranch(token, owner, repo, branch);
    if (!ensured.ok) return json({ error: ensured.error || 'Branch error' }, 500);

    const ghHeaders = { Authorization: `Bearer ${token}`, 'User-Agent': 'felizbay-admin' };
    const treeRes = await fetch(`${api}/git/trees/${branch}?recursive=1`, { headers: ghHeaders });
    if (!treeRes.ok) return json({ error: 'Failed to fetch repo tree' }, treeRes.status);
    const tree = (await treeRes.json()) as any;
    const paths: string[] = (tree.tree || [])
      .filter((t: any) => t.type === 'blob' && shouldScanPath(t.path || ''))
      .map((t: any) => t.path);

    const results = await Promise.all(
      paths.map(async (p) => {
        try {
          const r = await fetch(`${api}/contents/${p}?ref=${branch}`, { headers: ghHeaders });
          if (!r.ok) return null;
          const d = (await r.json()) as any;
          if (!d.content || d.encoding !== 'base64') return null;
          const match = scanFile(p, b64decode(d.content), rule, d.sha || '');
          if (!match) return null;
          return { path: match.path, sha: match.sha, occurrences: match.occurrences, diff: match.diff };
        } catch {
          return null;
        }
      })
    );

    const files = results.filter(Boolean) as { path: string; sha: string; occurrences: number; diff: any[] }[];
    const totalOccurrences = files.reduce((n, f) => n + f.occurrences, 0);
    return json({ success: true, rule, files, totalOccurrences, fileCount: files.length });
  }

  if (path === '/api/admin/refactor/apply' && request.method === 'POST') {
    const body = (await request.json()) as any;
    const changes: {
      path: string;
      sha: string;
      oldUrl?: string;
      newUrl?: string;
      oldName?: string;
      newName?: string;
    }[] = Array.isArray(body?.changes) ? body.changes : [];
    if (changes.length === 0) return json({ error: 'No changes to apply' }, 400);

    const branch = 'draft';
    const ensured = await ensureBranch(token, owner, repo, branch);
    if (!ensured.ok) return json({ error: ensured.error || 'Branch error' }, 500);

    const ghHeaders = { Authorization: `Bearer ${token}`, 'User-Agent': 'felizbay-admin' };
    const results: { path: string; ok: boolean; error?: string }[] = [];

    for (const change of changes) {
      try {
        const rule: RefactorRule = {
          oldUrl: change.oldUrl,
          newUrl: change.newUrl,
          oldName: change.oldName,
          newName: change.newName,
        };
        const readRes = await fetch(`${api}/contents/${change.path}?ref=${branch}`, { headers: ghHeaders });
        if (!readRes.ok) {
          results.push({ path: change.path, ok: false, error: `read failed (${readRes.status})` });
          continue;
        }
        const d = (await readRes.json()) as any;
        if (!d.content || d.encoding !== 'base64') {
          results.push({ path: change.path, ok: false, error: 'unexpected content format' });
          continue;
        }
        const original = b64decode(d.content);
        const { text: newContent, urlCount, nameCount } = applyRuleToText(original, rule);
        if (urlCount + nameCount === 0) {
          results.push({ path: change.path, ok: false, error: 'no matches found in current content' });
          continue;
        }
        const putRes = await fetch(`${api}/contents/${change.path}`, {
          method: 'PUT',
          headers: { ...ghHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: body?.commitMessage || 'Refactor link/name',
            content: b64encode(newContent),
            sha: d.sha,
            branch,
          }),
        });
        if (!putRes.ok) {
          const txt = await putRes.text();
          results.push({ path: change.path, ok: false, error: txt.slice(0, 200) });
        } else {
          results.push({ path: change.path, ok: true });
        }
      } catch (e) {
        results.push({ path: change.path, ok: false, error: String(e) });
      }
    }

    return json({ success: true, results });
  }

  if (path === '/api/admin/validate-links' && request.method === 'POST') {
    const branch = 'draft';
    const ensured = await ensureBranch(token, owner, repo, branch);
    if (!ensured.ok) return json({ error: ensured.error || 'Branch error' }, 500);

    const ghHeaders = { Authorization: `Bearer ${token}`, 'User-Agent': 'felizbay-admin' };
    const treeRes = await fetch(`${api}/git/trees/${branch}?recursive=1`, { headers: ghHeaders });
    if (!treeRes.ok) return json({ error: 'Failed to fetch repo tree' }, treeRes.status);
    const tree = (await treeRes.json()) as any;

    const dataPaths = (tree.tree || [])
      .filter((t: any) => t.type === 'blob' && shouldScanPath(t.path || ''))
      .map((t: any) => t.path);
    const slugSet = new Set<string>();
    for (const p of dataPaths) {
      const m = p.match(/^src\/(?:data\/pages|content\/[^/]+|data\/post|data\/product)\/(.+)\.(?:md|mdx|ya?ml|yml)$/);
      if (m) slugSet.add(m[1]);
    }

    const known = new Set<string>();
    const collectUrls = (text: string) => {
      const re = /(?:url|linkUrl|href|permalink|path|canonical)\s*[:=]\s*["']([^"']+)["']/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(text))) known.add(m[1]);
    };

    const configPath = 'src/config.yaml';
    const configRes = await fetch(`${api}/contents/${configPath}?ref=${branch}`, { headers: ghHeaders });
    if (configRes.ok) {
      const d = (await configRes.json()) as any;
      if (d.content && d.encoding === 'base64') collectUrls(b64decode(d.content));
    }

    const broken: { url: string; path: string }[] = [];
    let totalUrls = 0;

    const fileContents = await Promise.all(
      dataPaths.slice(0, 60).map(async (p: string) => {
        try {
          const r = await fetch(`${api}/contents/${p}?ref=${branch}`, { headers: ghHeaders });
          if (!r.ok) return null;
          const d = (await r.json()) as any;
          if (!d.content || d.encoding !== 'base64') return null;
          return { path: p, text: b64decode(d.content) };
        } catch {
          return null;
        }
      })
    );

    for (const item of fileContents) {
      if (!item) continue;
      const re = /(?:\burl\b|\blinkUrl\b|\bhref)\s*[:=]\s*["']([^"']+)["']/g;
      const linkRe = /\]\(([^)\s]+)\)/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(item.text))) {
        totalUrls++;
        const ref = m[1];
        if (!isInternalRef(ref)) continue;
        if (!known.has(ref) && !known.has(ref.replace(/\/$/, '')) && !slugSet.has(ref.replace(/^\//, ''))) {
          broken.push({ url: ref, path: item.path });
        }
      }
      while ((m = linkRe.exec(item.text))) {
        const ref = m[1];
        if (!ref || ref.startsWith('#')) continue;
        totalUrls++;
        if (!isInternalRef(ref)) continue;
        const clean = ref.split('#')[0];
        if (!known.has(clean) && !slugSet.has(clean.replace(/^\//, '')) && !slugSet.has(clean.replace(/\.mdx?$/, ''))) {
          broken.push({ url: ref, path: item.path });
        }
      }
    }

    return json({
      success: true,
      scannedFiles: fileContents.filter(Boolean).length,
      totalUrls,
      known: [...known],
      broken,
    });
  }

  if (path === '/api/admin/list' && request.method === 'GET') {
    const dir = urlParam(request, 'dir') || 'src/content/news';
    const res = await fetch(`${api}/contents/${dir}`, {
      headers: { Authorization: `Bearer ${token}`, 'User-Agent': 'felizbay-admin' },
    });
    const data = await res.json();
    return json(data);
  }

  if (path === '/api/admin/read' && request.method === 'GET') {
    const filePath = urlParam(request, 'path') || '';
    const branch = urlParam(request, 'branch') || 'main';
    const format = urlParam(request, 'format');
    const readUrl = `${api}/contents/${filePath}${branch !== 'main' ? `?ref=${branch}` : ''}`;
    const res = await fetch(readUrl, {
      headers: { Authorization: `Bearer ${token}`, 'User-Agent': 'felizbay-admin' },
    });
    const data = (await res.json()) as any;

    if (data.content && data.encoding === 'base64') {
      const decoded = b64decode(data.content);

      if (format === 'yaml') {
        try {
          const parsed = yaml.load(decoded);
          return json({ ...data, decoded, parsed });
        } catch {
          return json({ ...data, decoded, parsed: null, parseError: 'YAML parse failed' });
        }
      }

      if (format === 'frontmatter') {
        let frontmatter: Record<string, any> = {};
        let body = decoded;
        const match = decoded.match(/^---\s*\n([\s\S]*?)\n---\s*\n?/);
        if (match) {
          try {
            frontmatter = (yaml.load(match[1]) as Record<string, any>) || {};
          } catch {
            /* skip */
          }
          body = decoded.slice(match[0].length);
        }
        return json({ ...data, decoded, parsed: frontmatter, body });
      }

      return json({ ...data, decoded });
    }

    return json(data);
  }

  if (path === '/api/admin/create' && request.method === 'POST') {
    const body = (await request.json()) as any;
    const branch = String(body.branch || 'draft');

    let filePath: string;
    let content: string;
    let message: string;

    if (body.collection) {
      const dir = COLLECTION_DIRS[body.collection];
      if (!dir) return json({ error: `Unknown collection: ${body.collection}` }, 400);
      const title = String((body.frontmatter as any)?.title || body.title || 'untitled').trim();
      const rawName = String(body.filename || '').trim() || toSlug(title);
      const filename = rawName.replace(/\.(md|mdx)$/i, '');
      filePath = `${dir}/${filename}.mdx`;
      content = serializeMdx(body.frontmatter, body.body);
      message = String(body.commitMessage || body.message || `Create ${filename}`).trim();
    } else {
      filePath = String(body.path || '');
      content = String(body.content ?? '');
      message = String(body.message || 'Create via admin').trim();
    }
    if (!filePath) return json({ error: 'path is required' }, 400);

    const ensured = await ensureBranch(token, owner, repo, branch);
    if (!ensured.ok) return json({ error: ensured.error || 'Branch error' }, 500);

    const res = await fetch(`${api}/contents/${filePath}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'User-Agent': 'felizbay-admin',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message,
        content: b64encode(content),
        branch,
      }),
    });
    const data = await res.json();
    return json(data, res.status);
  }

  if (path === '/api/admin/update' && request.method === 'POST') {
    const body = (await request.json()) as any;

    if (body.format === 'yaml' && body.data) {
      body.content = yaml.dump(body.data, { lineWidth: -1, noRefs: true, sortKeys: false });
      body.message = body.commitMessage || body.message || 'Update via admin';
    }

    const { path: filePath, content, sha, message, branch } = body;
    const targetBranch = branch || 'draft';
    const ensured = await ensureBranch(token, owner, repo, targetBranch);
    if (!ensured.ok) return json({ error: ensured.error || 'Branch error' }, 500);
    const res = await fetch(`${api}/contents/${filePath}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'User-Agent': 'felizbay-admin',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: message || 'Update via admin',
        content: b64encode(content || ''),
        sha,
        branch: targetBranch,
      }),
    });
    const data = await res.json();
    return json(data, res.status);
  }

  if (path === '/api/admin/delete' && request.method === 'POST') {
    const { path: filePath, sha, message, branch } = (await request.json()) as any;
    const targetBranch = branch || 'draft';
    const ensured = await ensureBranch(token, owner, repo, targetBranch);
    if (!ensured.ok) return json({ error: ensured.error || 'Branch error' }, 500);
    const res = await fetch(`${api}/contents/${filePath}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${token}`,
        'User-Agent': 'felizbay-admin',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ message: message || 'Delete via admin', sha, branch: targetBranch }),
    });
    return json({ success: res.ok }, res.status);
  }

  if (path === '/api/admin/publish' && request.method === 'POST') {
    const res = await fetch(`${api}/merges`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'User-Agent': 'felizbay-admin',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ base: 'main', head: 'draft', commit_message: 'Publish drafts to production' }),
    });
    if (res.status === 204) {
      return json({ success: true, message: 'Nothing to publish — draft is up to date with main' });
    }
    const data = (await res.json()) as any;
    if (res.status === 409) {
      return json(
        { success: false, error: 'Merge conflict between draft and main. Resolve manually on GitHub.', conflict: data },
        409
      );
    }
    return json({ success: res.ok, ...data }, res.status);
  }

  if (path === '/api/admin/save-token' && request.method === 'POST') {
    const body = (await request.json()) as any;
    if (body?.action === 'clear') {
      const headers = new Headers({ 'Content-Type': 'application/json', ...CORS });
      headers.append('Set-Cookie', 'ks-gh-token=; Path=/; Secure; SameSite=Lax; Max-Age=0');
      return new Response(JSON.stringify({ success: true }), { status: 200, headers });
    }
    const newToken = body?.token;
    const verified =
      typeof newToken === 'string' && (newToken.startsWith('ghp_') || newToken.startsWith('github_pat_'));
    if (!verified)
      return json({ success: false, error: 'Invalid token format. Must start with ghp_ or github_pat_' }, 400);
    const headers = new Headers({ 'Content-Type': 'application/json', ...CORS });
    headers.append(
      'Set-Cookie',
      `ks-gh-token=${encodeURIComponent(newToken)}; Path=/; Secure; SameSite=Lax; Max-Age=${30 * 24 * 60 * 60}`
    );
    return new Response(JSON.stringify({ success: true, verified: true }), { status: 200, headers });
  }

  return json({ error: 'Admin endpoint not found', path }, 404);
}

// ---- DB helpers (new admin surface) ----

const SORT_COLUMNS = {
  name: user.name,
  email: user.email,
  createdAt: user.createdAt,
} as const;

async function listUsers(
  db: DB,
  params: { q?: string; page: number; pageSize: number; sortBy: string; sortDir: 'asc' | 'desc' }
) {
  const pattern = params.q ? `%${params.q.replace(/[%_!]/g, '!$&')}%` : null;
  const where = pattern
    ? or(sql`${user.email} LIKE ${pattern} ESCAPE '!'`, sql`${user.name} LIKE ${pattern} ESCAPE '!'`)
    : undefined;
  const sortCol = SORT_COLUMNS[params.sortBy as keyof typeof SORT_COLUMNS] ?? user.createdAt;
  const orderBy = params.sortDir === 'asc' ? asc(sortCol) : desc(sortCol);

  const [listed, [{ c: total }]] = await Promise.all([
    db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        image: user.image,
        role: user.role,
        banned: user.banned,
        banReason: user.banReason,
        banExpires: user.banExpires,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      })
      .from(user)
      .where(where)
      .orderBy(orderBy)
      .limit(params.pageSize)
      .offset(params.page * params.pageSize),
    db.select({ c: count() }).from(user).where(where),
  ]);

  return { rows: listed, total: Number(total) };
}

async function listInquiries(db: DB, params: { page: number; pageSize: number; status?: string }) {
  const where =
    params.status && INQUIRY_STATUSES.includes(params.status as InquiryStatus)
      ? eq(inquiry.status, params.status as InquiryStatus)
      : undefined;
  const [rows, [{ c: total }]] = await Promise.all([
    db
      .select()
      .from(inquiry)
      .where(where)
      .orderBy(desc(inquiry.createdAt))
      .limit(params.pageSize)
      .offset(params.page * params.pageSize),
    db.select({ c: count() }).from(inquiry).where(where),
  ]);
  return { rows, total: Number(total), status: params.status || 'all' };
}

async function exportInquiriesCsv(db: DB) {
  const rows = await db.select().from(inquiry).orderBy(desc(inquiry.createdAt)).limit(5000);
  const headers = [
    'id',
    'created_at',
    'name',
    'company',
    'country',
    'email',
    'whatsapp',
    'business_type',
    'quantity',
    'product_interest',
    'customization',
    'requirements',
    'subject',
    'message',
    'address',
    'zip',
    'tel',
    'status',
    'locale',
  ];
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    // CSV-injection guard: a cell that Excel/Sheets would evaluate as a formula
    // gets a leading quote so it renders as literal text (reference pattern).
    const guarded = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\n]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
  };
  const lines = rows.map((r) =>
    [
      r.id,
      r.createdAt,
      r.name,
      r.company,
      r.country,
      r.email,
      r.whatsapp,
      r.businessType,
      r.quantity,
      r.productInterest,
      r.customization,
      r.requirements,
      r.subject,
      r.message,
      r.address,
      r.zip,
      r.tel,
      r.status,
      r.locale,
    ]
      .map(esc)
      .join(',')
  );
  const csv = '\ufeff' + headers.join(',') + '\n' + lines.join('\n');
  const headersRes = new Headers({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="inquiries-${new Date().toISOString().slice(0, 10)}.csv"`,
    // Exports contain PII — never let a shared cache/CDN retain them.
    'Cache-Control': 'private, no-store',
  });
  return new Response(csv, { status: 200, headers: headersRes });
}

async function exportLeadsCsv(db: DB) {
  const rows = await db.select().from(lead).orderBy(desc(lead.createdAt)).limit(5000);
  const headers = [
    'rfq_number',
    'created_at',
    'name',
    'company',
    'country',
    'email',
    'phone',
    'business_type',
    'status',
    'owner_email',
    'source',
    'target_price',
    'delivery_date',
    'private_label',
    'packaging',
    'certifications',
    'factory_models',
    'estimated_value_cents',
    'currency',
    'notes',
  ];
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    const guarded = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\n]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
  };
  const lines = rows.map((r) =>
    [
      r.rfqNumber,
      r.createdAt,
      r.name,
      r.company,
      r.country,
      r.email,
      r.phone,
      r.businessType,
      r.status,
      r.ownerEmail,
      r.source,
      r.targetPrice,
      r.deliveryDate,
      r.privateLabel ? 'yes' : 'no',
      r.packaging,
      r.certifications,
      r.factoryModels,
      r.estimatedValueCents,
      r.currency,
      r.notes,
    ]
      .map(esc)
      .join(',')
  );
  const csv = '\ufeff' + headers.join(',') + '\n' + lines.join('\n');
  const headersRes = new Headers({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="leads-${new Date().toISOString().slice(0, 10)}.csv"`,
    'Cache-Control': 'private, no-store',
  });
  return new Response(csv, { status: 200, headers: headersRes });
}

// ---- News DB helpers ----

function toSlug(s: string): string {
  return String(s ?? '')
    .toLowerCase()
    .trim()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function parseTags(raw: string | string[] | null | undefined): string[] {
  if (Array.isArray(raw)) return raw.map(String).filter(Boolean);
  if (typeof raw === 'string') {
    try {
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr.map(String).filter(Boolean) : [];
    } catch {
      return raw
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
    }
  }
  return [];
}

function newsToApi(n: News) {
  const tags = parseTags(n.tags);
  return {
    id: n.id,
    slug: n.slug,
    title: n.title,
    excerpt: n.excerpt || '',
    body: n.body || '',
    image: n.image || '',
    category: n.category || '',
    tags,
    author: n.author || '',
    publishDate: new Date(n.publishDate).toISOString(),
    updateDate: n.updateDate ? new Date(n.updateDate).toISOString() : null,
    draft: !!n.draft,
    metadataTitle: n.metadataTitle || '',
    metadataDescription: n.metadataDescription || '',
    publishedURL: `/news/${n.slug}/`,
  };
}

const NEWS_SEARCHABLE = (q: string) =>
  or(
    sql`${newPost.title} LIKE ${q} ESCAPE '!'`,
    sql`${newPost.slug} LIKE ${q} ESCAPE '!'`,
    sql`${newPost.excerpt} LIKE ${q} ESCAPE '!'`
  );

async function listNews(request: Request, db: DB) {
  const url = new URL(request.url);
  const page = Math.max(0, Number(url.searchParams.get('page') || 0) || 0);
  const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get('pageSize') || 20) || 20));
  const q = url.searchParams.get('q') || '';
  const status = url.searchParams.get('status') || 'all';
  const pattern = q ? `%${q.replace(/[%_!]/g, '!$&')}%` : null;
  const filters = [];
  if (status === 'draft') filters.push(eq(newPost.draft, true));
  if (status === 'published') filters.push(eq(newPost.draft, false));
  if (pattern) filters.push(NEWS_SEARCHABLE(pattern));
  const where = filters.length ? and(...filters) : undefined;

  const [rows, [{ c: total }]] = await Promise.all([
    db
      .select()
      .from(newPost)
      .where(where)
      .orderBy(desc(newPost.publishDate))
      .limit(pageSize)
      .offset(page * pageSize),
    db.select({ c: count() }).from(newPost).where(where),
  ]);
  return json({ rows: rows.map(newsToApi), total: Number(total), page, pageSize, status });
}

async function getNews(request: Request, db: DB) {
  const slug = urlParam(request, 'slug') || '';
  if (!slug) return json({ error: 'slug required' }, 400);
  const rows = await db.select().from(newPost).where(eq(newPost.slug, slug)).limit(1);
  const post = rows[0];
  if (!post) return json({ error: 'Not found' }, 404);
  return json(newsToApi(post));
}

async function createNews(request: Request, db: DB) {
  const input = (await request.json()) as any;
  const title = String(input.title || '').trim();
  if (!title) return json({ error: 'title is required' }, 400);
  let slug = String(input.slug || '').trim() || toSlug(title);
  const existing = await db.select({ id: newPost.id }).from(newPost).where(eq(newPost.slug, slug)).limit(1);
  if (existing.length) slug = `${slug}-${Date.now().toString(36)}`;
  const publishDate = new Date(input.publishDate ? new Date(input.publishDate) : Date.now());
  const now = new Date();
  const id = crypto.randomUUID();
  await db.insert(newPost).values({
    id,
    slug,
    title,
    excerpt: String(input.excerpt || '') || null,
    body: String(input.body || '') || '',
    image: String(input.image || '') || null,
    category: String(input.category || '') || null,
    tags: JSON.stringify(parseTags(input.tags)),
    author: String(input.author || '') || null,
    publishDate,
    updateDate: null,
    draft: input.draft !== false,
    metadataTitle: String(input.metadataTitle || '') || null,
    metadataDescription: String(input.metadataDescription || '') || null,
    createdAt: now,
    updatedAt: now,
  });
  return json({ success: true, slug, id }, 201);
}

async function updateNews(request: Request, db: DB) {
  const body = (await request.json()) as any;
  const id = String(body.id || '');
  if (!id) return json({ error: 'id is required' }, 400);
  const rows = await db.select().from(newPost).where(eq(newPost.id, id)).limit(1);
  const existing = rows[0];
  if (!existing) return json({ error: 'Not found' }, 404);

  const title = String(body.title ?? existing.title).trim();
  const slug = String(body.slug ?? existing.slug).trim() || toSlug(title);
  if (slug !== existing.slug) {
    const clash = await db
      .select({ id: newPost.id })
      .from(newPost)
      .where(and(eq(newPost.slug, slug), sql`${newPost.id} != ${id}`))
      .limit(1);
    if (clash.length) return json({ error: `slug "${slug}" is already in use` }, 409);
  }
  const publishDate = body.publishDate ? new Date(body.publishDate) : existing.publishDate;

  await db
    .update(newPost)
    .set({
      slug,
      title,
      excerpt: typeof body.excerpt === 'string' ? body.excerpt || null : existing.excerpt,
      body: typeof body.body === 'string' ? body.body : existing.body,
      image: typeof body.image === 'string' ? body.image || null : existing.image,
      category: typeof body.category === 'string' ? body.category || null : existing.category,
      tags: JSON.stringify(parseTags(body.tags ?? existing.tags)),
      author: typeof body.author === 'string' ? body.author || null : existing.author,
      publishDate,
      updateDate: new Date(),
      draft: typeof body.draft === 'boolean' ? body.draft : existing.draft,
      metadataTitle: typeof body.metadataTitle === 'string' ? body.metadataTitle || null : existing.metadataTitle,
      metadataDescription:
        typeof body.metadataDescription === 'string' ? body.metadataDescription || null : existing.metadataDescription,
      updatedAt: new Date(),
    })
    .where(eq(newPost.id, id));

  return json({ success: true, slug });
}

async function deleteNews(request: Request, db: DB) {
  const body = (await request.json()) as any;
  const id = String(body.id || '');
  if (!id) return json({ error: 'id is required' }, 400);
  await db.delete(newPost).where(eq(newPost.id, id));
  return json({ success: true });
}

const COLLECTION_DIRS: Record<string, string> = {
  product: 'src/content/products',
  technology: 'src/content/technology',
  'case-use': 'src/content/case-use',
  news: 'src/content/news',
  post: 'src/content/news',
};

async function ensureBranch(
  token: string,
  owner: string,
  repo: string,
  branch: string
): Promise<{ ok: boolean; error?: string }> {
  if (branch === 'main') return { ok: true };
  const base = `https://api.github.com/repos/${owner}/${repo}`;
  const headers = { Authorization: `Bearer ${token}`, 'User-Agent': 'felizbay-admin' };
  const headRes = await fetch(`${base}/branches/${branch}`, { headers });
  if (headRes.ok) return { ok: true };
  if (headRes.status !== 404) {
    return { ok: false, error: `Cannot check branch ${branch}: ${headRes.status}` };
  }
  const mainRes = await fetch(`${base}/git/ref/heads/main`, { headers });
  if (!mainRes.ok) return { ok: false, error: 'Cannot resolve main HEAD' };
  const main = (await mainRes.json()) as { object: { sha: string } };
  const createRes = await fetch(`${base}/git/refs`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: main.object.sha }),
  });
  if (!createRes.ok) {
    return { ok: false, error: `Cannot create branch ${branch}: ${createRes.status}` };
  }
  return { ok: true };
}

function serializeMdx(frontmatter: Record<string, any>, body: string): string {
  const fm = yaml.dump(frontmatter || {}, { lineWidth: -1, noRefs: true, sortKeys: false });
  return `---\n${fm}---\n\n${body || ''}`;
}

// ---- GitHub-backed fallback ----

function urlParam(request: Request, key: string): string | null {
  const url = new URL(request.url);
  return url.searchParams.get(key);
}

function b64encode(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function b64decode(b64: string): string {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}
