export interface PeriodSaleItem {
  id: string;
  product_name: string;
  quantity: number;
}

export interface PeriodReturnItem {
  sale_item_id?: string;
  product_name: string;
  quantity: number;
}

export interface PeriodReturnRecord {
  created_at: string;
  items?: PeriodReturnItem[];
}

export interface PeriodInvoice<TItem extends PeriodSaleItem = PeriodSaleItem> {
  items: TItem[];
  returns?: PeriodReturnRecord[];
}

/**
 * Returns quantities attributed to return-event dates within [fromIso, toIso).
 * If an older return has no sale_item_id, it is only attributed when the product
 * name identifies exactly one invoice line; ambiguous legacy lines are left out
 * rather than inventing an allocation.
 */
export function collectReturnedQuantitiesByPeriod<
  TInvoice extends PeriodInvoice<TItem>,
  TItem extends PeriodSaleItem,
>(
  invoices: TInvoice[],
  fromIso: string,
  toIso: string,
): Map<string, number> {
  const returnedByItem = new Map<string, number>();

  for (const invoice of invoices) {
    for (const returnRecord of invoice.returns ?? []) {
      if (returnRecord.created_at < fromIso || returnRecord.created_at >= toIso) continue;

      for (const returnedLine of returnRecord.items ?? []) {
        const returnedQuantity = Number(returnedLine.quantity);
        if (!Number.isFinite(returnedQuantity) || returnedQuantity <= 0) continue;

        let saleItemId = returnedLine.sale_item_id;
        if (!saleItemId) {
          const matches = invoice.items.filter(
            (item) => item.product_name === returnedLine.product_name,
          );
          if (matches.length === 1) saleItemId = matches[0]?.id;
        }
        if (!saleItemId) continue;

        const saleItem = invoice.items.find((item) => item.id === saleItemId);
        if (!saleItem) continue;

        const soldQuantity = Number(saleItem.quantity);
        if (!Number.isFinite(soldQuantity) || soldQuantity <= 0) continue;

        const previous = returnedByItem.get(saleItemId) ?? 0;
        const accumulated = Math.round((previous + returnedQuantity) * 1000) / 1000;
        returnedByItem.set(saleItemId, Math.min(soldQuantity, accumulated));
      }
    }
  }

  return returnedByItem;
}
