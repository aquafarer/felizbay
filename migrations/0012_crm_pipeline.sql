-- B2B CRM: one lead per inquiry, with RFQ number, qualification status,
-- product interest, activity log, source attribution and quotation records.
CREATE TABLE IF NOT EXISTS lead (
  id TEXT PRIMARY KEY NOT NULL,
  inquiry_id TEXT,
  rfq_number TEXT NOT NULL,
  email TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  company TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  business_type TEXT NOT NULL DEFAULT 'other',
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'qualified', 'contacted', 'quoted', 'won', 'lost', 'closed')),
  owner_email TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  locale TEXT NOT NULL DEFAULT 'en',
  target_price TEXT NOT NULL DEFAULT '',
  delivery_date TEXT NOT NULL DEFAULT '',
  private_label INTEGER NOT NULL DEFAULT 0 CHECK (private_label IN (0, 1)),
  packaging TEXT NOT NULL DEFAULT '',
  certifications TEXT NOT NULL DEFAULT '',
  factory_models TEXT NOT NULL DEFAULT '',
  estimated_value_cents INTEGER CHECK (estimated_value_cents IS NULL OR estimated_value_cents >= 0),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (length(currency) = 3),
  notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (inquiry_id) REFERENCES inquiry (id) ON DELETE SET NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS lead_rfq_number_unique ON lead (rfq_number);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS lead_inquiry_unique ON lead (inquiry_id);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS lead_status_created_idx ON lead (status, created_at);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS lead_email_idx ON lead (email);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS lead_owner_idx ON lead (owner_email);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS lead_activity (
  id TEXT PRIMARY KEY NOT NULL,
  lead_id TEXT NOT NULL,
  activity_type TEXT NOT NULL CHECK (activity_type IN ('note', 'email', 'call', 'status_change', 'quotation')),
  body TEXT NOT NULL DEFAULT '',
  actor TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (lead_id) REFERENCES lead (id) ON DELETE CASCADE
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS lead_activity_lead_created_idx ON lead_activity (lead_id, created_at);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS lead_product_interest (
  id TEXT PRIMARY KEY NOT NULL,
  lead_id TEXT NOT NULL,
  product_interest TEXT NOT NULL DEFAULT '',
  factory_model TEXT NOT NULL DEFAULT '',
  sku TEXT NOT NULL DEFAULT '',
  quantity TEXT NOT NULL DEFAULT '',
  target_price TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (lead_id) REFERENCES lead (id) ON DELETE CASCADE
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS lead_product_interest_lead_idx ON lead_product_interest (lead_id);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS lead_source (
  id TEXT PRIMARY KEY NOT NULL,
  lead_id TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '',
  medium TEXT NOT NULL DEFAULT '',
  campaign TEXT NOT NULL DEFAULT '',
  referrer TEXT NOT NULL DEFAULT '',
  landing_path TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (lead_id) REFERENCES lead (id) ON DELETE CASCADE
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS lead_source_lead_idx ON lead_source (lead_id);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS quotation (
  id TEXT PRIMARY KEY NOT NULL,
  lead_id TEXT NOT NULL,
  quote_number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'accepted', 'rejected', 'expired')),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (length(currency) = 3),
  total_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_cents >= 0),
  valid_until TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (lead_id) REFERENCES lead (id) ON DELETE CASCADE
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS quotation_number_unique ON quotation (quote_number);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS quotation_lead_idx ON quotation (lead_id);
