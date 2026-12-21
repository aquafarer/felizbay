-- Payment provider transactions, webhook events and refunds.
-- provider_event_id is the idempotency key for webhook replays. Raw provider
-- payloads are stored in R2 (payload_hash points at the archived copy), not in
-- D1, so cardholder or billing data never lands in the primary database.
CREATE TABLE IF NOT EXISTS payment (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'stripe',
  provider_payment_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'authorized', 'paid', 'failed', 'cancelled', 'refunded', 'partially_refunded')
  ),
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (length(currency) = 3),
  method TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS payment_provider_id_unique ON payment (provider, provider_payment_id);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS payment_order_idx ON payment (order_id);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS payment_event (
  id TEXT PRIMARY KEY NOT NULL,
  provider TEXT NOT NULL DEFAULT 'stripe',
  provider_event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  order_id TEXT,
  payment_id TEXT,
  amount_cents INTEGER,
  currency TEXT CHECK (currency IS NULL OR length(currency) = 3),
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'processed', 'ignored', 'failed')),
  payload_hash TEXT NOT NULL DEFAULT '',
  error TEXT NOT NULL DEFAULT '',
  received_at INTEGER NOT NULL DEFAULT (unixepoch()),
  processed_at INTEGER,
  FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE SET NULL,
  FOREIGN KEY (payment_id) REFERENCES payment (id) ON DELETE SET NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS payment_event_provider_id_unique ON payment_event (provider, provider_event_id);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS payment_event_order_idx ON payment_event (order_id);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS payment_event_status_received_idx ON payment_event (status, received_at);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS refund (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL,
  payment_id TEXT,
  provider TEXT NOT NULL DEFAULT 'stripe',
  provider_refund_id TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (length(currency) = 3),
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'succeeded', 'failed', 'cancelled')),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE,
  FOREIGN KEY (payment_id) REFERENCES payment (id) ON DELETE SET NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS refund_provider_id_unique ON refund (provider, provider_refund_id);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS refund_order_idx ON refund (order_id);
