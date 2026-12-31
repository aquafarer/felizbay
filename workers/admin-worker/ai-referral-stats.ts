export interface AiReferralPlatform {
  platform: string;
  sessions: number;
  leadSessions: number;
  orders: number;
  revenueCents: number;
  leadRate: number | null;
  orderRate: number | null;
}

export interface AiLandingPage {
  landingPath: string;
  sessions: number;
  orders: number;
  revenueCents: number;
}

export interface AiReferralStats {
  sessions: number;
  leadSessions: number;
  orders: number;
  revenueCents: number;
  leadRate: number | null;
  orderRate: number | null;
  byPlatform: AiReferralPlatform[];
  landingPages: AiLandingPage[];
}

interface AggregateRow {
  platform?: string;
  landing_path?: string;
  sessions?: number;
  lead_sessions?: number;
  orders?: number;
  revenue_cents?: number;
}

function percentage(numerator: number, denominator: number): number | null {
  return denominator > 0 ? Number(((numerator / denominator) * 100).toFixed(1)) : null;
}

export async function loadAiReferralStats(db: D1Database, since: number): Promise<AiReferralStats> {
  const [aiSessions, aiLeads, aiOrders, aiLandingSessions, aiLandingOrders] = await Promise.all([
    db
      .prepare(
        `SELECT COALESCE(NULLIF(ai_platform, ''), 'other_ai') AS platform, COUNT(*) AS sessions
         FROM analytics_session
         WHERE ai_platform <> '' AND first_seen_at >= ?1
         GROUP BY COALESCE(NULLIF(ai_platform, ''), 'other_ai')`
      )
      .bind(since)
      .all(),
    db
      .prepare(
        `SELECT COALESCE(NULLIF(s.ai_platform, ''), 'other_ai') AS platform, COUNT(DISTINCT s.id) AS lead_sessions
         FROM analytics_session s JOIN analytics_event e ON e.session_id = s.id
         WHERE s.ai_platform <> '' AND e.event_name = 'generate_lead' AND e.created_at >= ?1
         GROUP BY COALESCE(NULLIF(s.ai_platform, ''), 'other_ai')`
      )
      .bind(since)
      .all(),
    db
      .prepare(
        `SELECT COALESCE(NULLIF(oa.ai_platform, ''), 'other_ai') AS platform,
                COUNT(*) AS orders, COALESCE(SUM(o.total_cents), 0) AS revenue_cents
         FROM order_attribution oa JOIN orders o ON o.id = oa.order_id
         WHERE o.payment_status = 'paid' AND o.created_at >= ?1 AND oa.ai_platform <> ''
         GROUP BY COALESCE(NULLIF(oa.ai_platform, ''), 'other_ai')`
      )
      .bind(since)
      .all(),
    db
      .prepare(
        `SELECT s.landing_path AS landing_path, COUNT(*) AS sessions
         FROM analytics_session s
         WHERE s.ai_platform <> '' AND s.first_seen_at >= ?1
         GROUP BY s.landing_path ORDER BY sessions DESC LIMIT 20`
      )
      .bind(since)
      .all(),
    db
      .prepare(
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

  const aiMap = new Map<string, Omit<AiReferralPlatform, 'leadRate' | 'orderRate'>>();
  const aiEntry = (platform: string) => {
    let entry = aiMap.get(platform);
    if (!entry) {
      entry = { platform, sessions: 0, leadSessions: 0, orders: 0, revenueCents: 0 };
      aiMap.set(platform, entry);
    }
    return entry;
  };
  for (const row of (aiSessions.results ?? []) as AggregateRow[]) {
    const entry = aiEntry(String(row.platform || 'other_ai'));
    entry.sessions = Number(row.sessions ?? 0);
  }
  for (const row of (aiLeads.results ?? []) as AggregateRow[]) {
    const entry = aiEntry(String(row.platform || 'other_ai'));
    entry.leadSessions = Number(row.lead_sessions ?? 0);
  }
  for (const row of (aiOrders.results ?? []) as AggregateRow[]) {
    const entry = aiEntry(String(row.platform || 'other_ai'));
    entry.orders = Number(row.orders ?? 0);
    entry.revenueCents = Number(row.revenue_cents ?? 0);
  }
  const byPlatform = Array.from(aiMap.values())
    .map((entry) => ({
      ...entry,
      leadRate: percentage(entry.leadSessions, entry.sessions),
      orderRate: percentage(entry.orders, entry.sessions),
    }))
    .sort((a, b) => b.sessions - a.sessions || b.orders - a.orders);

  const totals = byPlatform.reduce(
    (acc, entry) => ({
      sessions: acc.sessions + entry.sessions,
      leadSessions: acc.leadSessions + entry.leadSessions,
      orders: acc.orders + entry.orders,
      revenueCents: acc.revenueCents + entry.revenueCents,
    }),
    { sessions: 0, leadSessions: 0, orders: 0, revenueCents: 0 }
  );

  const landingMap = new Map<string, AiLandingPage>();
  const landingEntry = (landingPath: string) => {
    let entry = landingMap.get(landingPath);
    if (!entry) {
      entry = { landingPath, sessions: 0, orders: 0, revenueCents: 0 };
      landingMap.set(landingPath, entry);
    }
    return entry;
  };
  for (const row of (aiLandingSessions.results ?? []) as AggregateRow[]) {
    const entry = landingEntry(String(row.landing_path || '/'));
    entry.sessions = Number(row.sessions ?? 0);
  }
  for (const row of (aiLandingOrders.results ?? []) as AggregateRow[]) {
    const entry = landingEntry(String(row.landing_path || '/'));
    entry.orders = Number(row.orders ?? 0);
    entry.revenueCents = Number(row.revenue_cents ?? 0);
  }
  const landingPages = Array.from(landingMap.values()).sort(
    (a, b) => b.sessions - a.sessions || b.orders - a.orders
  );

  return {
    ...totals,
    leadRate: percentage(totals.leadSessions, totals.sessions),
    orderRate: percentage(totals.orders, totals.sessions),
    byPlatform,
    landingPages,
  };
}
