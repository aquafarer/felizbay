-- Checkout confirmation access: an order stores an unguessable token so the
-- static confirmation page can fetch its own order via /api/orders/:number
-- without exposing a public order list. cart_id links the order back to the
-- anonymous cart so a paid webhook can mark the cart converted.
ALTER TABLE orders ADD COLUMN cart_id TEXT;--> statement-breakpoint
ALTER TABLE orders ADD COLUMN public_token TEXT;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS orders_public_token_unique ON orders (public_token) WHERE public_token IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS orders_cart_idx ON orders (cart_id);
