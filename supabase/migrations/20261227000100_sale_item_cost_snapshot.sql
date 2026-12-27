-- Persist the unit cost with each sale line so historical COGS does not change
-- when the product's current purchase cost is edited.
ALTER TABLE public.sale_items
  ADD COLUMN IF NOT EXISTS unit_cost numeric(12, 2);

CREATE OR REPLACE FUNCTION public.set_sale_item_unit_cost_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.unit_cost IS NULL AND NEW.product_id IS NOT NULL THEN
    SELECT p.cost
      INTO NEW.unit_cost
      FROM public.products AS p
     WHERE p.id = NEW.product_id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sale_items_unit_cost_snapshot ON public.sale_items;

CREATE TRIGGER sale_items_unit_cost_snapshot
BEFORE INSERT ON public.sale_items
FOR EACH ROW
EXECUTE FUNCTION public.set_sale_item_unit_cost_snapshot();
