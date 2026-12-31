import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { loadAiReferralStats } from '../workers/admin-worker/ai-referral-stats';

function applyMigrations(db: DatabaseSync): void {
  const dir = path.resolve(import.meta.dirname, '..', 'migrations');
  const files = fs
    .readdirSync(dir)
    .filter((file) => file.endsWith('.sql'))
    .sort();
  for (const file of files) {
    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const part of sql.split(/-->\s*statement-breakpoint/g)) {
      const statement = part.trim();
      if (statement) db.exec(statement);
    }
  }
}

type LocalD1 = Parameters<typeof loadAiReferralStats>[0];

function d1FromSqlite(db: DatabaseSync): LocalD1 {
  return {
    prepare(sql: string) {
      let values: (string | number | bigint | null | Uint8Array)[] = [];
      const statement = {
        bind(...args: unknown[]) {
          values = args as (string | number | bigint | null | Uint8Array)[];
          return statement;
        },
        async all() {
          return { results: db.prepare(sql).all(...values) };
        },
      };
      return statement;
    },
  } as unknown as LocalD1;
}

async function mainAsync(): Promise<void> {
  const db = new DatabaseSync(':memory:');
  applyMigrations(db);
  const now = Math.floor(Date.now() / 1000);
  const since = now - 30 * 86400;

  db.exec(`
    INSERT INTO analytics_session (id, first_seen_at, last_seen_at, landing_path, referrer_host, referral_channel, ai_platform)
    VALUES
      ('sess_c1', ${now}, ${now}, '/products/round-blue-drop-stitch-pool/', 'chatgpt.com', 'ai', 'chatgpt'),
      ('sess_c2', ${now}, ${now}, '/products/round-blue-drop-stitch-pool/', 'chatgpt.com', 'ai', 'chatgpt'),
      ('sess_p1', ${now}, ${now}, '/guides/how-to-choose-inflatable-pool/', 'perplexity.ai', 'ai', 'perplexity'),
      ('sess_g1', ${now}, ${now}, '/', 'google.com', '', ''),
      ('sess_d1', ${now}, ${now}, '/', '', '', '');
  `);
  db.exec(`
    INSERT INTO analytics_event (session_id, event_name, order_id, locale, created_at)
    VALUES
      ('sess_c1', 'generate_lead', NULL, 'en', ${now}),
      ('sess_c2', 'begin_checkout', 'ord_c1', 'en', ${now}),
      ('sess_p1', 'generate_lead', NULL, 'en', ${now}),
      ('sess_p1', 'begin_checkout', 'ord_p1', 'en', ${now});
  `);
  const c1Event = db.prepare("SELECT id FROM analytics_event WHERE session_id = 'sess_c2'").get() as { id: number };
  const p1Event = db
    .prepare("SELECT id FROM analytics_event WHERE session_id = 'sess_p1' AND event_name = 'begin_checkout'")
    .get() as { id: number };
  db.exec(`
    INSERT INTO orders (id, order_number, email, subtotal_cents, total_cents, payment_status, status, locale, created_at)
    VALUES
      ('ord_c1', 'FB-C1', 'c1@example.com', 10000, 10000, 'paid', 'paid', 'en', ${now}),
      ('ord_p1', 'FB-P1', 'p1@example.com', 5000, 5000, 'paid', 'paid', 'en', ${now});
    INSERT INTO order_attribution (order_id, first_touch_event_id, last_touch_event_id, model, source, medium, campaign, referral_channel, ai_platform)
    VALUES
      ('ord_c1', ${c1Event.id}, ${c1Event.id}, 'last', 'chatgpt', 'ai_referral', '', 'ai', 'chatgpt'),
      ('ord_p1', ${p1Event.id}, ${p1Event.id}, 'last', 'perplexity', 'ai_referral', '', 'ai', 'perplexity');
  `);

  const stats = await loadAiReferralStats(d1FromSqlite(db), since);
  assert.equal(stats.sessions, 3);
  assert.equal(stats.leadSessions, 2);
  assert.equal(stats.orders, 2);
  assert.equal(stats.revenueCents, 15000);
  assert.equal(stats.leadRate, 66.7);
  assert.equal(stats.orderRate, 66.7);
  const chatgpt = stats.byPlatform.find((row) => row.platform === 'chatgpt');
  const perplexity = stats.byPlatform.find((row) => row.platform === 'perplexity');
  assert.ok(chatgpt && perplexity);
  assert.deepEqual(
    {
      sessions: chatgpt.sessions,
      leadSessions: chatgpt.leadSessions,
      orders: chatgpt.orders,
      revenueCents: chatgpt.revenueCents,
    },
    { sessions: 2, leadSessions: 1, orders: 1, revenueCents: 10000 }
  );
  assert.equal(chatgpt.leadRate, 50);
  assert.equal(chatgpt.orderRate, 50);
  assert.equal(perplexity.leadRate, 100);
  assert.equal(perplexity.orderRate, 100);
  assert.equal(
    stats.byPlatform.some((row) => row.platform === 'google'),
    false
  );
  assert.equal(stats.landingPages[0].landingPath, '/products/round-blue-drop-stitch-pool/');
  assert.equal(stats.landingPages[0].sessions, 2);
  assert.equal(stats.landingPages[0].orders, 1);
  assert.equal(stats.landingPages[0].revenueCents, 10000);

  console.log(
    '[ai-referral-stats] OK — sessions 3, lead events 2, paid orders 2, revenue 15000, landing pages aggregated'
  );
}

mainAsync().catch((error) => {
  console.error(error);
  process.exit(1);
});
