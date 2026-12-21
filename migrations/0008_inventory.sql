-- Inventory: per-SKU availability plus short-lived reservations during checkout.
-- quantity_reserved is the held amount; available = quantity_available -
-- quantity_reserved. Reservations expire so abandoned carts release stock.
CREATE TABLE IF NOT EXISTS inventory_item (
  sku TEXT PRIMARY KEY NOT NULL,
  product_id TEXT NOT NULL,
  quantity_available INTEGER NOT NULL DEFAULT 0 CHECK (quantity_available >= 0),
  quantity_reserved INTEGER NOT NULL DEFAULT 0 CHECK (quantity_reserved >= 0),
  track_inventory INTEGER NOT NULL DEFAULT 0 CHECK (track_inventory IN (0, 1)),
  allow_backorder INTEGER NOT NULL DEFAULT 0 CHECK (allow_backorder IN (0, 1)),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  CHECK (quantity_reserved <= quantity_available OR allow_backorder = 1)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS inventory_item_product_idx ON inventory_item (product_id);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS inventory_reservation (
  id TEXT PRIMARY KEY NOT NULL,
  sku TEXT NOT NULL,
  cart_id TEXT,
  order_id TEXT,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  status TEXT NOT NULL DEFAULT 'held' CHECK (status IN ('held', 'committed', 'released', 'expired')),
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  CHECK (cart_id IS NOT NULL OR order_id IS NOT NULL),
  FOREIGN KEY (sku) REFERENCES inventory_item (sku) ON DELETE RESTRICT,
  FOREIGN KEY (cart_id) REFERENCES cart (id) ON DELETE CASCADE,
  FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS inventory_reservation_sku_status_idx ON inventory_reservation (sku, status);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS inventory_reservation_cart_idx ON inventory_reservation (cart_id);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS inventory_reservation_order_idx ON inventory_reservation (order_id);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS inventory_reservation_expires_idx ON inventory_reservation (status, expires_at);
