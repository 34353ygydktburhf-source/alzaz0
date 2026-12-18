# Supabase Backend Repair Handoff

This document records backend changes needed to complete the remaining LIV Cashier fixes.
The repository is connected to Lovable. Per `AGENTS.md`, database schema and migrations must be changed through Lovable, not by adding or editing local migration files.

## Verified current contract

The checked-in generated Supabase types currently describe:

- `payment_method` enum values: `cash | card | wallet | credit`.
- `open_shift` accepts only `p_opening_cash: number`.
- `complete_sale` accepts `p_items: Json`, `p_discount`, `p_paid`, `p_payment_method`, and optional `p_customer_id`.
- `create_return` accepts `p_sale_id`, `p_items`, and optional `p_reason`.
- `invoice_details` accepts only `p_invoice_no`.
- `sale_items` currently exposes `id, sale_id, product_id, product_name, unit, quantity, unit_price, line_total`; there is no sale-time `unit_cost` column in the generated type.
- `sale_return_items` records `sale_item_id`, `quantity`, and `refund_amount`, but its generated type does not expose an explicit cost reversal value.
- The checked-in generated schema contains no stock-batch table or cloud-side stock-location split.

These are generated client contracts, not a substitute for inspecting the live database. Confirm the live schema, triggers, policies, and function bodies in Lovable before applying changes.

## 1. Payment rail identity

### Problem

The UI supports InstaPay and bank transfer, but the database enum cannot store these values independently. The application currently maps both to `card` in Supabase mode so they do not get recorded as cash. This preserves drawer arithmetic but loses the true payment rail in cloud invoices and reports.

### Required backend change

Extend the payment model to distinguish at least:

- `cash`
- `card`
- `wallet`
- `instapay`
- `transfer`
- `credit`

Update all dependent function argument/return types and payment columns, including:

- `sales.payment_method`
- `customer_payments.method`
- `supplier_payments.method` (verify exact live relation name)
- `sale_returns.refund_method`
- `create_purchase`, `complete_sale`, `collect_customer_payment`, and `record_supplier_payment` RPC contracts.
- Reporting queries and invoice detail payloads.

Do not represent InstaPay or bank transfer as cash. Reports and shift closing must count only `cash` as physical drawer cash.

### Acceptance tests

1. A cash payment increases expected drawer cash.
2. InstaPay and bank transfer are separately stored and separately reported.
3. Neither InstaPay nor bank transfer changes physical cash expected in the drawer.
4. Customer collections and supplier payments preserve each rail and reconcile to the correct account.

## 2. Opening shift balances

### Problem

The UI collects opening cash, wallet, and machine balances. The current Supabase `open_shift` RPC accepts only `p_opening_cash`. The app now blocks nonzero wallet/machine inputs in cloud mode rather than silently discarding them.

### Required backend change

Add opening wallet and opening machine balances to the shift model, RPC input, RPC return type, shift query, close-shift accounting, and drawer reconciliation.

Keep all opening balances non-negative and associate them with the same shift record. Define whether a machine account can go below zero and enforce that policy transactionally.

### Acceptance tests

1. Opening a shift with cash/wallet/machine values stores all three values.
2. Reopening a shift is rejected if a shift is already open for that employee/store, according to the store's intended policy.
3. The close-shift expected balance reconciles each account separately.
4. Zero balances remain valid.

## 3. Immutable cost of goods sold

### Problem

The local application stores sale-time `unit_cost` on invoice items. The cloud `sale_items` type does not currently expose this field, so cloud reports estimate COGS using the product's current cost. Editing a product cost can therefore rewrite historical profit.

### Required backend change

Persist immutable sale-time unit cost with each sale item. If batch costing is enabled in cloud mode, persist the source batch identifier and the actual allocated quantity/cost per line. The server-side `complete_sale` function must select/validate stock and price/cost atomically; do not trust cost values supplied by the browser.

For returns, retain the link to the original sale item and record the cost reversal using the original sale-time unit cost. Do not calculate historical COGS from the product's current cost.

### Acceptance tests

1. Sell quantity 2 at a sale-time unit cost of 10. COGS for the invoice remains 20 after the product's current cost is changed to 15.
2. Return one unit in a later period. The original sale period remains historically reproducible; the return period records the reversal separately.
3. Defective returns are not restored to sellable stock, but the cost loss and inventory movement are recorded consistently.
4. A sale spanning multiple batches preserves each batch's own cost and quantity.

## 4. Atomic exchange transaction

### Problem

The current application performs a return and replacement sale as two separate RPC calls. If the return commits and the replacement sale fails, the exchange is only partially recorded. UI-side matching of the payment method does not make these two calls atomic.

### Required backend change

Create one server-side `exchange_sale` transaction/RPC that:

1. Locks and validates the original sale items and remaining return quantities.
2. Computes the exact refund value from the original invoice discounts and prior returns.
3. Validates replacement products, prices, available stock, and cost allocations.
4. Creates the return and replacement sale together in one database transaction.
5. Applies only the net amount due:
   - positive difference: collect from the customer;
   - negative difference: refund the customer;
   - zero difference: no cash movement.
6. Preserves the selected payment rail and records the refund/collection destination.
7. Returns both resulting invoice/return identifiers and the exact settled difference.

### Acceptance tests

1. If any validation fails, neither the return nor replacement sale is persisted.
2. If the return succeeds, the replacement sale is guaranteed to commit in the same transaction.
3. A replacement worth 120 against a return of 100 collects exactly 20, not 120.
4. A replacement worth 80 against a return of 100 refunds exactly 20, not 100 plus a separate replacement payment.
5. Inventory, drawer, customer balance, sales, returns, and audit history all reconcile.

## 5. Cloud stock batches and locations

### Problem

Batch quantities, batch cost/sell price, and display/warehouse splits are currently local-storage data. Cloud supplier purchases update cloud product stock but do not create the same cost-specific batch records used by the POS allocation logic.

### Required backend change

Create/confirm relational tables for stock batches and stock locations, with:

- product ID
- purchase invoice/item source
- original and remaining quantity
- immutable cost and selling price
- created/received timestamp
- location (display/warehouse)
- inventory movement/audit references

Update `create_purchase`, `complete_sale`, `create_return`, stock transfer, damaged-goods, and inventory adjustment operations to update these records in one transaction. Cloud POS should request batch allocation from the server or use a server-enforced allocation result; never treat localStorage as the cloud stock ledger.

### Acceptance tests

1. A purchase line creates one cost-specific batch and increases total product stock by the same quantity.
2. Moving quantity from warehouse to display changes location only, not total stock or COGS.
3. A sale consumes the correct batches and records the exact cost in sale items.
4. A normal return restores the original batch; a defective return is quarantined as damaged stock.
5. Deleting or editing a purchase that has downstream sales is blocked or handled with an auditable reversal, never by silently deleting consumed stock history.

## 6. Invoice ownership and Row Level Security

The frontend now filters invoice lists and checks invoice ownership before opening invoice details. This improves the user experience but is not a security boundary.

Audit and enforce RLS for:

- `sales`
- `sale_items`
- `sale_returns`
- `sale_return_items`
- customer details returned through invoice payloads

Cashiers should read only invoices they are allowed to view; managers/owners should follow the store's configured `all_invoices` permission. The `invoice_details` RPC must enforce the same rule server-side and must not leak invoice/customer details to an unauthorized caller.

### Acceptance tests

1. Direct PostgREST table queries by a cashier cannot retrieve another cashier's invoice or line items.
2. Direct calls to `invoice_details` enforce role and ownership checks.
3. An authorized manager/owner can view all invoices when permitted.
4. Revoking an employee's access takes effect server-side, regardless of cached frontend query data.

## Rollout requirements

- Apply schema/function/policy changes through Lovable.
- Regenerate `src/integrations/supabase/types.ts` from the live schema; do not hand-edit generated types.
- Deploy functions and schema changes before shipping a client that depends on the new RPC contract.
- Provide backward-compatible handling or a controlled migration plan for existing invoices, returns, shifts, and payment rows.
- Test against a staging database with representative existing data before production rollout.
