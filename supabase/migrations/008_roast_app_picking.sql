-- ============================================================
-- 008: picking orders ("alistar") through the roasting app
--  - orders.picking: what came out of which container; null = not picked
--  - roast_app_lots: which coffee each green lot of the roasting app is.
--    Every harvest brings a new code, so it is edited from Inventory.
-- Idempotent: safe to re-run.
-- ============================================================

ALTER TABLE orders ADD COLUMN IF NOT EXISTS picking JSONB;
COMMENT ON COLUMN orders.picking IS
  'Answer of the roasting app when the order was picked: date, containers, grams and batches. Null = not picked.';

CREATE TABLE IF NOT EXISTS roast_app_lots (
  user_id      UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  lot_code     TEXT NOT NULL,
  inventory_id UUID NOT NULL REFERENCES inventory(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, lot_code)
);

ALTER TABLE roast_app_lots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage their own roast app lots" ON roast_app_lots;
CREATE POLICY "Users can manage their own roast app lots"
  ON roast_app_lots FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON roast_app_lots TO authenticated;

INSERT INTO roast_app_lots (user_id, lot_code, inventory_id)
SELECT i.user_id, l.code, i.id
FROM (VALUES
  ('DEM-2026-01', 'Café Tradicional'),
  ('DEM-2026-02', 'Café Tradicional'),
  ('DEH-2026-01', 'Café Gourmet Honey'),
  ('DEN-2026-01', 'Café Gourmet Natural'),
  ('FCC-2026-01', 'Café Especialidad')
) AS l(code, coffee)
JOIN inventory i ON i.item_name = l.coffee
ON CONFLICT (user_id, lot_code) DO NOTHING;
