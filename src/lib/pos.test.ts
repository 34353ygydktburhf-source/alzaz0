import { describe, expect, it } from "vitest";

import {
  addToCart,
  applyBatchAllocationsToCart,
  asReceivedPaymentMethod,
  toSupabasePaymentMethod,
  cartSubtotal,
  calculateSaleTotals,
  discountAmount,
  expectedDrawerCash,
  isDiscountAllowed,
  parseHeldItems,
  paymentBreakdown,
  reconcileCart,
  resumeHeldCart,
  type SellableProduct,
} from "./pos";

const tea: SellableProduct = {
  id: "t",
  name: "شاي",
  barcode: "111",
  unit: "علبة",
  price: 12.5,
  stock: 3,
  is_active: true,
};

describe("cashier discount limit", () => {
  it("lets a cashier give exactly the store limit (10% of 200 = 20)", () => {
    expect(isDiscountAllowed(["cashier"], 200, 20, 10)).toBe(true);
  });
  it("blocks a cashier above the store limit", () => {
    expect(isDiscountAllowed(["cashier"], 200, 20.01, 10)).toBe(false);
  });
  it("follows the limit the owner sets (25% of 200 = 50)", () => {
    expect(isDiscountAllowed(["cashier"], 200, 50, 25)).toBe(true);
    expect(isDiscountAllowed(["cashier"], 200, 50.01, 25)).toBe(false);
  });
  it("lets a manager or admin go above the cashier limit", () => {
    expect(isDiscountAllowed(["manager"], 200, 100, 10)).toBe(true);
    expect(isDiscountAllowed(["admin"], 200, 200, 10)).toBe(true);
  });
  it("never allows a discount bigger than the invoice", () => {
    expect(isDiscountAllowed(["admin"], 200, 200.01, 10)).toBe(false);
  });
});

describe("payment methods", () => {
  it("cash returns change and must cover the total", () => {
    expect(paymentBreakdown("cash", 87.5, 100)).toEqual({
      paid: 100,
      change: 12.5,
      due: 0,
      enough: true,
    });
    expect(paymentBreakdown("cash", 87.5, 80).enough).toBe(false);
  });
  it("card and e-wallet are paid in full with no change", () => {
    expect(paymentBreakdown("card", 87.5, 0)).toEqual({
      paid: 87.5,
      change: 0,
      due: 0,
      enough: true,
    });
    expect(paymentBreakdown("wallet", 87.5, 0)).toEqual({
      paid: 87.5,
      change: 0,
      due: 0,
      enough: true,
    });
  });
  it("credit sales leave the whole total due on the customer", () => {
    expect(paymentBreakdown("credit", 87.5, 0)).toEqual({
      paid: 0,
      change: 0,
      due: 87.5,
      enough: true,
    });
  });
});

describe("payment method persistence", () => {
  it("maps InstaPay and bank transfer to a non-cash Supabase method", () => {
    expect(toSupabasePaymentMethod("instapay")).toBe("card");
    expect(toSupabasePaymentMethod("transfer")).toBe("card");
    expect(toSupabasePaymentMethod("cash")).toBe("cash");
  });

  it("does not allow customer credit to be recorded as a received payment", () => {
    expect(asReceivedPaymentMethod("instapay")).toBe("instapay");
    expect(() => asReceivedPaymentMethod("credit")).toThrow();
  });
});

describe("sale totals", () => {
  it("rounds subtotal and clamps discounts to the available subtotal", () => {
    const lines = [
      { ...tea, price: 1.005, quantity: 1 },
      { ...tea, productId: "tea-2", price: 2.005, quantity: 1 },
    ];
    expect(calculateSaleTotals(lines, 5)).toEqual({
      subtotal: 3.02,
      discount: 3.02,
      total: 0,
    });
  });

  it("treats negative and non-finite discounts as zero", () => {
    expect(calculateSaleTotals([{ ...tea, price: 10.25, quantity: 2 }], -5)).toEqual({
      subtotal: 20.5,
      discount: 0,
      total: 20.5,
    });
    expect(calculateSaleTotals([{ ...tea, price: 10.25, quantity: 2 }], Number.NaN)).toEqual({
      subtotal: 20.5,
      discount: 0,
      total: 20.5,
    });
  });
});

describe("cart", () => {
  it("never adds more than the stock on hand", () => {
    let r = addToCart([], tea, 3);
    expect(r.ok).toBe(true);
    r = addToCart(r.lines, tea);
    expect(r.ok).toBe(false);
  });
  it("totals lines and applies a percent discount", () => {
    const { lines } = addToCart([], tea, 2);
    expect(cartSubtotal(lines)).toBe(25);
    expect(discountAmount(25, { mode: "percent", value: 10 })).toBe(2.5);
  });
  it("a saved cart picks up new prices and drops products that ran out", () => {
    const { lines } = addToCart([], tea, 2);
    expect(reconcileCart(lines, [{ ...tea, price: 15 }])[0]?.price).toBe(15);
    expect(reconcileCart(lines, [{ ...tea, stock: 0 }])).toEqual([]);
  });
});

describe("shift close", () => {
  it("expected cash is opening cash plus cash sales", () => {
    expect(expectedDrawerCash(500, 1250.75)).toBe(1750.75);
  });
});

describe("batch allocation cart lines", () => {
  it("keeps equal sell prices separate when cost or batch identity differs", () => {
    const lines = applyBatchAllocationsToCart([], tea, [
      { batchId: "lot-a", batchLabel: "دفعة أ", quantity: 2, sellPrice: 20, costPrice: 12 },
      { batchId: "lot-b", batchLabel: "دفعة ب", quantity: 3, sellPrice: 20, costPrice: 15 },
      { batchId: "lot-a", batchLabel: "دفعة أ", quantity: 1, sellPrice: 20, costPrice: 12 },
    ]);

    expect(lines).toHaveLength(2);
    expect(
      lines.map((line) => ({
        batchId: line.batchId,
        cost: line.cost,
        quantity: line.quantity,
      })),
    ).toEqual([
      { batchId: "lot-a", cost: 12, quantity: 3 },
      { batchId: "lot-b", cost: 15, quantity: 3 },
    ]);
  });
});

describe("held invoices", () => {
  const live = [
    { id: "a", name: "أرز", barcode: "1", unit: "كيس", price: 30, stock: 5, is_active: true },
    { id: "b", name: "سكر", barcode: "2", unit: "كيلو", price: 20, stock: 1, is_active: true },
  ];
  const held = [
    { productId: "a", name: "أرز", unit: "كيس", price: 30, quantity: 2, stock: 10 },
    { productId: "b", name: "سكر", unit: "كيلو", price: 20, quantity: 3, stock: 10 },
  ];

  it("resumes unchanged when price and stock still allow it", () => {
    const r = resumeHeldCart([held[0]!], live);
    expect(r.changed).toBe(false);
    expect(r.lines[0]?.quantity).toBe(2);
  });

  it("cuts a held quantity to the stock left and flags the change", () => {
    const r = resumeHeldCart(held, live);
    expect(r.lines.find((l) => l.productId === "b")?.quantity).toBe(1);
    expect(r.changed).toBe(true);
  });

  it("uses today's price, not the price when held", () => {
    const r = resumeHeldCart([held[0]!], [{ ...live[0]!, price: 35 }]);
    expect(r.lines[0]?.price).toBe(35);
    expect(r.changed).toBe(true);
  });

  it("drops products that were removed or ran out", () => {
    const r = resumeHeldCart(held, [{ ...live[0]!, stock: 0 }]);
    expect(r.lines).toHaveLength(0);
    expect(r.changed).toBe(true);
  });

  it("ignores malformed saved lines", () => {
    expect(
      parseHeldItems([
        { productId: "a", quantity: 2 },
        { quantity: 1 },
        null,
        { productId: "x", quantity: 0 },
      ]),
    ).toHaveLength(1);
    expect(parseHeldItems("bad")).toEqual([]);
  });
});
