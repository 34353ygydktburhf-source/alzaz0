import { beforeEach, describe, expect, it } from "vitest";

import { addMockReturn, getMockInvoices, getMockReturns, saveMockInvoices } from "./mock-data";

function seedInvoice() {
  saveMockInvoices([
    {
      sale: {
        id: "sale-return-test",
        invoice_no: 7001,
        created_at: "2026-12-01T10:00:00.000Z",
        payment_method: "cash",
        subtotal: 30,
        discount: 3,
        total: 27,
        paid_amount: 27,
        change_amount: 0,
        cashier_name: "كاشير الاختبار",
        cashier_id: "cashier-1",
        customer_id: null,
        customer_name: null,
        customer_phone: null,
      },
      items: [
        {
          id: "sale-item-1",
          product_id: null,
          product_name: "صنف اختبار",
          unit: "قطعة",
          unit_price: 10,
          unit_cost: 6,
          quantity: 3,
          line_total: 30,
          returned_quantity: 1,
        },
      ],
      returns: [],
      refunded: 9,
    },
  ]);
}

describe("local return validation", () => {
  beforeEach(() => {
    localStorage.clear();
    seedInvoice();
  });

  it("rejects returning more than the remaining invoice quantity before persisting anything", () => {
    expect(() =>
      addMockReturn(
        "sale-return-test",
        [{ sale_item_id: "sale-item-1", quantity: 3 }],
        "مرتجع عادي",
        "كاشير الاختبار",
      ),
    ).toThrow("أكبر من المتبقي");

    expect(getMockReturns()).toHaveLength(0);
    expect(getMockInvoices()[0]?.items[0]?.returned_quantity).toBe(1);
    expect(getMockInvoices()[0]?.refunded).toBe(9);
  });

  it("merges duplicate requests for the same sale item into one validated return line", () => {
    const result = addMockReturn(
      "sale-return-test",
      [
        { sale_item_id: "sale-item-1", quantity: 1 },
        { sale_item_id: "sale-item-1", quantity: 1 },
      ],
      "مرتجع عادي",
      "كاشير الاختبار",
    );

    expect(result.total).toBe(18);
    expect(getMockReturns()).toHaveLength(1);
    expect(getMockInvoices()[0]?.items[0]?.returned_quantity).toBe(3);
    expect(getMockInvoices()[0]?.refunded).toBe(27);
    expect(getMockInvoices()[0]?.returns[0]?.items).toEqual([
      {
        sale_item_id: "sale-item-1",
        product_name: "صنف اختبار",
        quantity: 2,
        refund_amount: 18,
      },
    ]);
  });

  it("rejects unknown sale item IDs and empty return requests", () => {
    expect(() => addMockReturn("sale-return-test", [], "مرتجع عادي", "كاشير الاختبار")).toThrow(
      "اختر صنفاً",
    );

    expect(() =>
      addMockReturn(
        "sale-return-test",
        [{ sale_item_id: "not-in-this-invoice", quantity: 1 }],
        "مرتجع عادي",
        "كاشير الاختبار",
      ),
    ).toThrow("لا ينتمي إلى الفاتورة");

    expect(getMockReturns()).toHaveLength(0);
  });

  it("rejects non-finite or non-positive quantities", () => {
    expect(() =>
      addMockReturn(
        "sale-return-test",
        [{ sale_item_id: "sale-item-1", quantity: Number.NaN }],
        "مرتجع عادي",
        "كاشير الاختبار",
      ),
    ).toThrow("بيانات المرتجع غير صالحة");

    expect(() =>
      addMockReturn(
        "sale-return-test",
        [{ sale_item_id: "sale-item-1", quantity: 0 }],
        "مرتجع عادي",
        "كاشير الاختبار",
      ),
    ).toThrow("بيانات المرتجع غير صالحة");
  });
});
