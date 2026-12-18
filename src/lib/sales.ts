/**
 * Invoice, return, customer-credit and purchase rules shared by the phase 4 screens.
 * The database functions (create_return, collect_customer_payment, create_purchase,
 * record_supplier_payment) re-check all of these; the screens mirror them for instant feedback.
 */
import { round2, type PaymentMethod } from "@/lib/pos";

/** Share of each line actually paid after the invoice discount. */
export function paidRatio(subtotal: number, total: number): number {
  return subtotal > 0 ? total / subtotal : 0;
}

/** Refund for returning `quantity` of a line: the line's share of the discounted invoice. */
export function returnLineRefund(
  unitPrice: number,
  quantity: number,
  subtotal: number,
  total: number,
): number {
  return round2(unitPrice * quantity * paidRatio(subtotal, total));
}

export function remainingQuantity(sold: number, returned: number): number {
  return Math.max(0, round2(sold - returned));
}

/** Net sales for a reporting period may be negative when old invoices are refunded. */
export function calculatePeriodNetSales(collected: number, refunds: number): number {
  return round2(collected - refunds);
}

export interface ReturnDraftLine {
  name: string;
  unitPrice: number;
  sold: number;
  returned: number;
  quantity: number;
}

/** First problem with a return draft, or null when it can be submitted. */
export function returnDraftError(lines: ReturnDraftLine[]): string | null {
  const chosen = lines.filter((l) => l.quantity !== 0);
  if (chosen.length === 0) return "اختر صنفاً واحداً على الأقل للمرتجع";
  for (const l of chosen) {
    if (!(l.quantity > 0)) return "الكمية المرتجعة يجب أن تكون أكبر من صفر";
    if (l.quantity > remainingQuantity(l.sold, l.returned))
      return `الكمية المرتجعة من "${l.name}" أكبر من المتبقي في الفاتورة`;
  }
  return null;
}

/** Total refund for a draft, never more than what is still unrefunded on the invoice. */
export function returnDraftTotal(
  lines: ReturnDraftLine[],
  sale: { subtotal: number; total: number; alreadyRefunded: number },
): number {
  const sum = round2(
    lines.reduce(
      (s, l) => s + returnLineRefund(l.unitPrice, l.quantity, sale.subtotal, sale.total),
      0,
    ),
  );
  return Math.min(sum, Math.max(0, round2(sale.total - sale.alreadyRefunded)));
}

export type InvoiceStatus = "paid" | "credit" | "partial_return" | "returned";

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  paid: "مدفوعة",
  credit: "آجلة",
  partial_return: "مرتجع جزئي",
  returned: "مرتجعة بالكامل",
};

export function invoiceStatus(
  total: number,
  refunded: number,
  method: PaymentMethod,
): InvoiceStatus {
  if (refunded > 0 && refunded >= total) return "returned";
  if (refunded > 0) return "partial_return";
  return method === "credit" ? "credit" : "paid";
}

/** Where a refund goes, by the original payment method. */
export function refundDestination(method: PaymentMethod): string {
  switch (method) {
    case "cash":
      return "يُرد نقداً من درج ورديتك";
    case "credit":
      return "يُخصم من رصيد العميل الآجل";
    case "card":
      return "يُرد على البطاقة البنكية";
    case "wallet":
      return "يُرد على فودافون كاش / المحفظة";
    case "instapay":
      return "يُرد عبر إنستا باي (InstaPay)";
    case "transfer":
      return "يُرد عبر التحويل البنكي";
  }
}

/** A payment is valid when positive and no more than what is owed. */
export function paymentError(amount: number, owed: number): string | null {
  if (!(amount > 0)) return "المبلغ يجب أن يكون أكبر من صفر";
  if (round2(amount) > round2(owed)) return "المبلغ أكبر من الرصيد المستحق";
  return null;
}

export interface PurchaseDraftLine {
  productId: string;
  quantity: number;
  unitCost: number;
}

export function purchaseTotal(lines: PurchaseDraftLine[]): number {
  return round2(lines.reduce((s, l) => s + round2(l.quantity * l.unitCost), 0));
}

export function purchaseDraftError(lines: PurchaseDraftLine[], paid: number): string | null {
  if (lines.length === 0) return "أضف صنفاً واحداً على الأقل";
  if (lines.some((l) => !(l.quantity > 0))) return "الكمية يجب أن تكون أكبر من صفر";
  if (lines.some((l) => !(l.unitCost >= 0))) return "سعر الشراء لا يمكن أن يكون سالباً";
  if (paid < 0) return "المبلغ المدفوع لا يمكن أن يكون سالباً";
  if (round2(paid) > purchaseTotal(lines)) return "المبلغ المدفوع أكبر من إجمالي الفاتورة";
  return null;
}
