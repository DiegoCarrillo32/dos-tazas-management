-- ============================================================
-- 007: order cost follows the roaster cost model (Costos 2026-12-10)
--  - cost_overhead_per_roast: electricity, cleaning, heater parts,
--    depreciation (roaster + grinder), transport and accountant, per roast
--  - cost_grinding_per_kg: grinding labor + burrs, per kg of ground coffee
--  - grind_loss_percentage: extra loss when grinding
-- Idempotent: safe to re-run.
-- ============================================================

ALTER TABLE user_settings
  ADD COLUMN IF NOT EXISTS cost_overhead_per_roast NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cost_grinding_per_kg    NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS grind_loss_percentage   NUMERIC NOT NULL DEFAULT 0;

ALTER TABLE user_settings DROP CONSTRAINT IF EXISTS user_settings_grind_loss_range;
ALTER TABLE user_settings ADD CONSTRAINT user_settings_grind_loss_range
  CHECK (grind_loss_percentage >= 0 AND grind_loss_percentage < 100);

COMMENT ON COLUMN user_settings.cost_overhead_per_roast IS 'Per-roast cost besides green coffee and labor: electricity, cleaning, heater parts, depreciation, transport, accountant.';
COMMENT ON COLUMN user_settings.cost_grinding_per_kg IS 'Grinding cost per kg of ground coffee (labor + burr wear).';
COMMENT ON COLUMN user_settings.grind_loss_percentage IS 'Weight lost when grinding, in percent.';
