-- Privacy-safe commerce analytics and order attribution.
-- No PII: anonymous session ids, coarse device/country, UTM fields and SKU
-- level events only. Raw IP addresses and emails are deliberately excluded.
CREATE TABLE IF NOT EXISTS analytics_session (
  id TEXT PRIMARY KEY NOT NULL,
  first_seen_at INTEGER NOT NULL DEFAULT (unixepoch()),
  last_seen_at INTEGER NOT NULL DEFAULT (unixepoch()),
  locale TEXT NOT NULL DEFAULT 'en',
  country_code TEXT,
  device_type TEXT NOT NULL DEFAULT 'unknown' CHECK (device_type IN ('desktop', 'tablet', 'mobile', 'unknown')),
  landing_path TEXT NOT NULL DEFAULT '',
  referrer_host TEXT NOT NULL DEFAULT '',
  utm_source TEXT NOT NULL DEFAULT '',
  utm_medium TEXT NOT NULL DEFAULT '',
  utm_campaign TEXT NOT NULL DEFAULT '',
  utm_content TEXT NOT NULL DEFAULT '',
  utm_term TEXT NOT NULL DEFAULT ''
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS analytics_session_last_seen_idx ON analytics_session (last_seen_at);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS analytics_event (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  event_name TEXT NOT NULL CHECK (
    event_name IN (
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
      'advisor_recommendation'
    )
  ),
  product_id TEXT,
  sku TEXT,
  order_id TEXT,
  value_cents INTEGER CHECK (value_cents IS NULL OR value_cents >= 0),
  currency TEXT CHECK (currency IS NULL OR length(currency) = 3),
  locale TEXT NOT NULL DEFAULT 'en',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (session_id) REFERENCES analytics_session (id) ON DELETE CASCADE
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS analytics_event_session_created_idx ON analytics_event (session_id, created_at);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS analytics_event_name_created_idx ON analytics_event (event_name, created_at);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS analytics_event_sku_created_idx ON analytics_event (sku, created_at);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS analytics_event_order_idx ON analytics_event (order_id);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS order_attribution (
  order_id TEXT PRIMARY KEY NOT NULL,
  first_touch_event_id INTEGER,
  last_touch_event_id INTEGER,
  model TEXT NOT NULL DEFAULT 'last' CHECK (model IN ('first', 'last', 'linear')),
  source TEXT NOT NULL DEFAULT '',
  medium TEXT NOT NULL DEFAULT '',
  campaign TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE,
  FOREIGN KEY (first_touch_event_id) REFERENCES analytics_event (id) ON DELETE SET NULL,
  FOREIGN KEY (last_touch_event_id) REFERENCES analytics_event (id) ON DELETE SET NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS order_attribution_source_idx ON order_attribution (source, medium, campaign);
