-- ============================================================
-- 009: workers only log their hours, and partners don't read inventory.
-- Idempotent: safe to re-run.
-- ============================================================

ALTER POLICY "Workers can view roaster orders"    ON public.orders    USING (false);
ALTER POLICY "Workers can view roaster customers" ON public.customers USING (false);
ALTER POLICY "Workers can view roaster inventory" ON public.inventory USING (false);
ALTER POLICY "Partners can view roaster inventory" ON public.inventory USING (false);

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
