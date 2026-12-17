-- ============================================================
-- 006: order traceability
--  - created/updated stamps and who made them
--  - status timestamps (roasted_at, delivered_at, paid_at)
--  - soft delete (deleted_at, deleted_by, delete_reason)
--  - optional POS reference
--  - order_events: one row per insert/update/delete, written by trigger
--  - v_orders: analysis view (live orders, Costa Rica local date, margin)
-- Idempotent: safe to re-run.
-- ============================================================

-- ---------- Columns ----------
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS created_at    TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS updated_at    TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS created_by    UUID REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS updated_by    UUID REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS roasted_at    TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS delivered_at  TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS paid_at       TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_at    TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by    UUID REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS delete_reason TEXT,
  ADD COLUMN IF NOT EXISTS pos_reference TEXT;

COMMENT ON COLUMN orders.order_date IS 'When the sale happened (editable).';
COMMENT ON COLUMN orders.created_at IS 'When the row was recorded. Backfilled from order_date for orders before 2026-12-17.';
COMMENT ON COLUMN orders.pos_reference IS 'Optional POS order number/reference for sales made at the kiosk.';

-- Older orders: the only timestamp we have is order_date.
UPDATE orders SET created_at = order_date WHERE created_at IS NULL;
UPDATE orders SET updated_at = created_at WHERE updated_at IS NULL;

ALTER TABLE orders
  ALTER COLUMN created_at SET DEFAULT now(),
  ALTER COLUMN created_at SET NOT NULL,
  ALTER COLUMN updated_at SET DEFAULT now(),
  ALTER COLUMN updated_at SET NOT NULL;

CREATE INDEX IF NOT EXISTS orders_live_order_date_idx ON orders (user_id, order_date) WHERE deleted_at IS NULL;

-- ---------- Stamps (BEFORE trigger) ----------
CREATE OR REPLACE FUNCTION public.orders_stamp()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := COALESCE(NEW.created_at, now());
    NEW.created_by := COALESCE(NEW.created_by, auth.uid());
    IF NEW.fulfillment_status IN ('roasted', 'delivered') THEN
      NEW.roasted_at := COALESCE(NEW.roasted_at, now());
    END IF;
    IF NEW.fulfillment_status = 'delivered' THEN
      NEW.delivered_at := COALESCE(NEW.delivered_at, now());
    END IF;
    IF NEW.payment_status = 'paid' THEN
      NEW.paid_at := COALESCE(NEW.paid_at, now());
    END IF;
  ELSE
    -- History of when the row was created can't be rewritten.
    NEW.created_at := OLD.created_at;
    NEW.created_by := OLD.created_by;

    IF NEW.fulfillment_status IS DISTINCT FROM OLD.fulfillment_status THEN
      IF NEW.fulfillment_status = 'pending' THEN
        NEW.roasted_at := NULL;
        NEW.delivered_at := NULL;
      ELSIF NEW.fulfillment_status = 'roasted' THEN
        NEW.roasted_at := COALESCE(NEW.roasted_at, now());
        NEW.delivered_at := NULL;
      ELSE -- delivered (roasted step may have been skipped)
        NEW.delivered_at := now();
      END IF;
    END IF;

    IF NEW.payment_status IS DISTINCT FROM OLD.payment_status THEN
      NEW.paid_at := CASE WHEN NEW.payment_status = 'paid' THEN now() ELSE NULL END;
    END IF;

    IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
      NEW.deleted_by := COALESCE(NEW.deleted_by, auth.uid());
    ELSIF NEW.deleted_at IS NULL THEN
      NEW.deleted_by := NULL;
      NEW.delete_reason := NULL;
    END IF;
  END IF;

  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS orders_stamp ON orders;
CREATE TRIGGER orders_stamp
  BEFORE INSERT OR UPDATE ON orders
  FOR EACH ROW EXECUTE FUNCTION public.orders_stamp();

-- ---------- Event log ----------
CREATE TABLE IF NOT EXISTS order_events (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- No FK: history must survive a hard delete of the order.
  order_id   UUID NOT NULL,
  user_id    UUID NOT NULL,          -- order owner (roaster), for RLS
  action     TEXT NOT NULL CHECK (action IN ('created', 'updated', 'status_changed', 'deleted', 'restored', 'purged')),
  changes    JSONB,                  -- {"field": {"old": ..., "new": ...}}
  snapshot   JSONB,                  -- full row on created / deleted / purged
  actor_id   UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS order_events_order_idx ON order_events (order_id, created_at);
CREATE INDEX IF NOT EXISTS order_events_user_idx ON order_events (user_id, created_at);

ALTER TABLE order_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners can view their order events" ON order_events;
CREATE POLICY "Owners can view their order events"
  ON order_events FOR SELECT TO authenticated
  USING (auth.uid() = user_id);
-- No insert/update/delete policies: only the trigger writes, and the log is append-only.

CREATE OR REPLACE FUNCTION public.orders_log_event()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old JSONB;
  v_new JSONB;
  v_changes JSONB := '{}'::jsonb;
  v_key TEXT;
  v_action TEXT;
  v_status_only BOOLEAN := true;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO order_events (order_id, user_id, action, snapshot, actor_id)
    VALUES (NEW.id, NEW.user_id, 'created', to_jsonb(NEW), auth.uid());
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    INSERT INTO order_events (order_id, user_id, action, snapshot, actor_id)
    VALUES (OLD.id, OLD.user_id, 'purged', to_jsonb(OLD), auth.uid());
    RETURN OLD;
  END IF;

  v_old := to_jsonb(OLD) - ARRAY['updated_at', 'updated_by'];
  v_new := to_jsonb(NEW) - ARRAY['updated_at', 'updated_by'];

  FOR v_key IN SELECT jsonb_object_keys(v_new) LOOP
    IF v_new -> v_key IS DISTINCT FROM v_old -> v_key THEN
      v_changes := v_changes || jsonb_build_object(v_key, jsonb_build_object('old', v_old -> v_key, 'new', v_new -> v_key));
      IF v_key NOT IN ('fulfillment_status', 'payment_status', 'roasted_at', 'delivered_at', 'paid_at') THEN
        v_status_only := false;
      END IF;
    END IF;
  END LOOP;

  IF v_changes = '{}'::jsonb THEN
    RETURN NEW;
  END IF;

  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
    v_action := 'deleted';
  ELSIF NEW.deleted_at IS NULL AND OLD.deleted_at IS NOT NULL THEN
    v_action := 'restored';
  ELSIF v_status_only THEN
    v_action := 'status_changed';
  ELSE
    v_action := 'updated';
  END IF;

  INSERT INTO order_events (order_id, user_id, action, changes, snapshot, actor_id)
  VALUES (
    NEW.id, NEW.user_id, v_action, v_changes,
    CASE WHEN v_action = 'deleted' THEN to_jsonb(NEW) END,
    auth.uid()
  );
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.orders_log_event() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.orders_stamp() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS orders_log_event ON orders;
CREATE TRIGGER orders_log_event
  AFTER INSERT OR UPDATE OR DELETE ON orders
  FOR EACH ROW EXECUTE FUNCTION public.orders_log_event();

-- ---------- Partners never see deleted orders ----------
CREATE OR REPLACE FUNCTION public.partner_orders()
RETURNS TABLE (
  id UUID,
  user_id UUID,
  customer_id UUID,
  preparation_method TEXT,
  roast_level TEXT,
  amount_grams INTEGER,
  bag_count BIGINT,
  total_price NUMERIC,
  fulfillment_status fulfillment_status_type,
  payment_status payment_status_type,
  origin_notes TEXT,
  inventory_id UUID,
  bag_type_id UUID,
  order_date TIMESTAMPTZ,
  company_name TEXT,
  partner_id UUID,
  item_name TEXT,
  customer_name TEXT,
  customer_phone TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT o.id, o.user_id, o.customer_id, o.preparation_method, o.roast_level,
         o.amount_grams, o.bag_count, o.total_price, o.fulfillment_status,
         o.payment_status, o.origin_notes, o.inventory_id, o.bag_type_id,
         o.order_date, o.company_name, o.partner_id,
         i.item_name, c.full_name, c.phone
  FROM orders o
  JOIN b2b_partners p ON p.id = o.partner_id
  LEFT JOIN inventory i ON i.id = o.inventory_id
  LEFT JOIN customers c ON c.id = o.customer_id
  WHERE p.partner_user_id = auth.uid()
    AND p.status = 'active'
    AND o.deleted_at IS NULL
$$;

REVOKE EXECUTE ON FUNCTION public.partner_orders() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_orders() TO authenticated;

-- ---------- Analysis view ----------
-- security_invoker: the view applies the caller's RLS on orders.
CREATE OR REPLACE VIEW public.v_orders
WITH (security_invoker = true) AS
SELECT
  o.id,
  o.user_id,
  o.order_date,
  (o.order_date AT TIME ZONE 'America/Costa_Rica')::date AS order_day_cr,
  o.created_at,
  o.customer_id,
  c.full_name AS customer_name,
  o.company_name,
  o.partner_id,
  CASE WHEN o.partner_id IS NOT NULL OR NULLIF(trim(o.company_name), '') IS NOT NULL THEN 'b2b' ELSE 'retail' END AS channel,
  o.inventory_id,
  i.item_name,
  o.preparation_method,
  (o.preparation_method <> 'Whole Bean') AS is_ground,
  o.roast_level,
  o.amount_grams,
  o.bag_count,
  o.bag_type_id,
  o.total_price,
  o.total_cost,
  o.total_price - o.total_cost AS profit,
  CASE WHEN o.total_price > 0 AND o.total_cost IS NOT NULL
       THEN round((o.total_price - o.total_cost) / o.total_price, 4) END AS margin,
  o.fulfillment_status,
  o.payment_status,
  o.roasted_at,
  o.delivered_at,
  o.paid_at,
  o.delivered_at - o.order_date AS time_to_deliver,
  o.paid_at - o.order_date AS time_to_pay,
  o.pos_reference,
  o.origin_notes
FROM orders o
LEFT JOIN customers c ON c.id = o.customer_id
LEFT JOIN inventory i ON i.id = o.inventory_id
WHERE o.deleted_at IS NULL;

GRANT SELECT ON public.v_orders TO authenticated;
