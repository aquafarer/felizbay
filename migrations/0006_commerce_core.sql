-- Commerce core: anonymous carts, orders, order items and addresses.
-- Money is stored in integer cents; timestamps are Unix seconds.
-- customer_id is intentionally not a foreign key here: the customer table is
-- introduced in 0009_customer_data.sql so guest checkout can create an order
-- before an account exists. Application code validates the link.
CREATE TABLE IF NOT EXISTS cart (
  id TEXT PRIMARY KEY NOT NULL,
  token TEXT NOT NULL,
  customer_id TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'converted', 'abandoned', 'expired')),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (length(currency) = 3),
  locale TEXT NOT NULL DEFAULT 'en',
  country_code TEXT,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS cart_token_unique ON cart (token);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS cart_status_expires_idx ON cart (status, expires_at);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS cart_customer_idx ON cart (customer_id);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS cart_item (
  id TEXT PRIMARY KEY NOT NULL,
  cart_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  sku TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_amount_cents INTEGER NOT NULL CHECK (unit_amount_cents >= 0),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (length(currency) = 3),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (cart_id) REFERENCES cart (id) ON DELETE CASCADE
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS cart_item_cart_sku_unique ON cart_item (cart_id, sku);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS cart_item_cart_idx ON cart_item (cart_id);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY NOT NULL,
  order_number TEXT NOT NULL,
  customer_id TEXT,
  email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_payment' CHECK (
    status IN (
      'pending_payment',
      'payment_processing',
      'paid',
      'processing',
      'shipped',
      'delivered',
      'cancelled',
      'refund_pending',
      'refunded',
      'payment_failed'
    )
  ),
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (
    payment_status IN ('unpaid', 'pending', 'paid', 'partially_refunded', 'refunded', 'failed')
  ),
  fulfillment_status TEXT NOT NULL DEFAULT 'unfulfilled' CHECK (
    fulfillment_status IN ('unfulfilled', 'partial', 'fulfilled', 'cancelled')
  ),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (length(currency) = 3),
  subtotal_cents INTEGER NOT NULL DEFAULT 0 CHECK (subtotal_cents >= 0),
  shipping_cents INTEGER NOT NULL DEFAULT 0 CHECK (shipping_cents >= 0),
  tax_cents INTEGER NOT NULL DEFAULT 0 CHECK (tax_cents >= 0),
  discount_cents INTEGER NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  total_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_cents >= 0),
  locale TEXT NOT NULL DEFAULT 'en',
  country_code TEXT,
  shipping_method TEXT,
  tracking_number TEXT,
  tracking_url TEXT,
  notes TEXT NOT NULL DEFAULT '',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  paid_at INTEGER,
  shipped_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  CHECK (total_cents = subtotal_cents + shipping_cents + tax_cents - discount_cents)
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS orders_number_unique ON orders (order_number);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS orders_email_idx ON orders (email);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS orders_status_created_idx ON orders (status, created_at);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS orders_customer_idx ON orders (customer_id);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS order_item (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  product_slug TEXT NOT NULL,
  product_name TEXT NOT NULL,
  sku TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_amount_cents INTEGER NOT NULL CHECK (unit_amount_cents >= 0),
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (length(currency) = 3),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS order_item_order_idx ON order_item (order_id);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS order_item_sku_idx ON order_item (sku);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS order_address (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL,
  address_type TEXT NOT NULL CHECK (address_type IN ('shipping', 'billing')),
  name TEXT NOT NULL,
  company TEXT NOT NULL DEFAULT '',
  line1 TEXT NOT NULL,
  line2 TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL,
  region TEXT NOT NULL DEFAULT '',
  postal_code TEXT NOT NULL,
  country_code TEXT NOT NULL CHECK (length(country_code) = 2),
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS order_address_order_type_unique ON order_address (order_id, address_type);
