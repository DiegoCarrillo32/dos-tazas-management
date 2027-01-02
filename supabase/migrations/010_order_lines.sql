-- ============================================================
-- 010: one order with several coffees
--  Each row of `orders` stays one coffee, bag size and grind, with its own
--  price and cost, so stock, analytics and history keep working per coffee.
--  Rows delivered together point to the first one with delivery_id; the first
--  one, and every order of a single coffee, leaves it null.
-- Idempotent: safe to re-run.
-- ============================================================

ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_id UUID REFERENCES orders(id) ON DELETE SET NULL;
COMMENT ON COLUMN orders.delivery_id IS
  'First row of the order this line is delivered with. Null = it is the first or the only one.';

CREATE INDEX IF NOT EXISTS orders_delivery_idx ON orders (delivery_id) WHERE delivery_id IS NOT NULL;
COMMENT ON COLUMN orders.picking IS
  'Parts packed so far, as the roasting app answered each one: pedido_id, date, containers, grams and batches. Null = nothing packed.';
