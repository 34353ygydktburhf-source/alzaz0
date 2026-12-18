import { describe, expect, it } from "vitest";

import { expectedDrawerCash } from "./pos";
import {
  calculatePeriodNetSales,
  invoiceStatus,
  paymentError,
  purchaseDraftError,
  purchaseTotal,
  returnDraftError,
  returnDraftTotal,
  returnLineRefund,
} from "./sales";

describe("period net sales", () => {
  it("allows a negative result when refunds from older invoices exceed current sales", () => {
    expect(calculatePeriodNetSales(0, 125)).toBe(-125);
    expect(calculatePeriodNetSales(80, 125)).toBe(-45);
  });

  it("rounds net sales to two decimal places", () => {
    expect(calculatePeriodNetSales(100.105, 20.102)).toBe(80);
  });
});

describe("returns", () => {
  it("refunds a line's share of the invoice after discount", () => {
    // 2 × 25 = 50 subtotal, 5 discount, 45 paid → each item refunds 22.50
    expect(returnLineRefund(25, 1, 50, 45)).toBe(22.5);
  });

  it("rejects returning more than what is left on the invoice", () => {
    const err = returnDraftError([
      { name: "شاي", unitPrice: 10, sold: 3, returned: 2, quantity: 2 },
    ]);
    expect(err).toContain("أكبر من المتبقي");
    expect(
      returnDraftError([{ name: "شاي", unitPrice: 10, sold: 3, returned: 2, quantity: 1 }]),
    ).toBeNull();
  });

  it("never refunds more than the unrefunded invoice total", () => {
    const lines = [{ name: "أ", unitPrice: 33.33, sold: 3, returned: 0, quantity: 3 }];
    expect(returnDraftTotal(lines, { subtotal: 99.99, total: 99.99, alreadyRefunded: 0.5 })).toBe(
      99.49,
    );
  });

  it("labels fully and partly returned invoices", () => {
    expect(invoiceStatus(45, 45, "cash")).toBe("returned");
    expect(invoiceStatus(45, 22.5, "cash")).toBe("partial_return");
    expect(invoiceStatus(45, 0, "credit")).toBe("credit");
  });
});

describe("shift drawer", () => {
  it("subtracts cash refunds and adds cash collected from customers", () => {
    expect(expectedDrawerCash(100, 45, 22.5, 30)).toBe(152.5);
  });
});

describe("customer and supplier payments", () => {
  it("rejects paying more than what is owed", () => {
    expect(paymentError(60, 50)).toBe("المبلغ أكبر من الرصيد المستحق");
    expect(paymentError(50, 50)).toBeNull();
    expect(paymentError(0, 50)).not.toBeNull();
  });
});

describe("purchases", () => {
  it("totals lines and rejects paying more than the invoice", () => {
    const lines = [
      { productId: "a", quantity: 10, unitCost: 15 },
      { productId: "b", quantity: 2, unitCost: 7.5 },
    ];
    expect(purchaseTotal(lines)).toBe(165);
    expect(purchaseDraftError(lines, 200)).toBe("المبلغ المدفوع أكبر من إجمالي الفاتورة");
    expect(purchaseDraftError(lines, 165)).toBeNull();
  });
});
