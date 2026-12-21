-- Customer records and saved addresses. Guest checkout can create an order
-- without a customer row; the row is created/linked when the buyer opts in or
-- signs in with the existing better-auth user table.
CREATE TABLE IF NOT EXISTS customer (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  locale TEXT NOT NULL DEFAULT 'en',
  country_code TEXT,
  auth_user_id TEXT,
  marketing_opt_in INTEGER NOT NULL DEFAULT 0 CHECK (marketing_opt_in IN (0, 1)),
  marketing_opt_in_at INTEGER,
  marketing_source TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (auth_user_id) REFERENCES user (id) ON DELETE SET NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS customer_email_unique ON customer (lower(email));--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS customer_auth_user_unique ON customer (auth_user_id) WHERE auth_user_id IS NOT NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS customer_address (
  id TEXT PRIMARY KEY NOT NULL,
  customer_id TEXT NOT NULL,
  address_type TEXT NOT NULL DEFAULT 'shipping' CHECK (address_type IN ('shipping', 'billing')),
  name TEXT NOT NULL,
  company TEXT NOT NULL DEFAULT '',
  line1 TEXT NOT NULL,
  line2 TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL,
  region TEXT NOT NULL DEFAULT '',
  postal_code TEXT NOT NULL,
  country_code TEXT NOT NULL CHECK (length(country_code) = 2),
  phone TEXT NOT NULL DEFAULT '',
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (customer_id) REFERENCES customer (id) ON DELETE CASCADE
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS customer_address_customer_idx ON customer_address (customer_id);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS customer_address_default_unique ON customer_address (customer_id, address_type) WHERE is_default = 1;
