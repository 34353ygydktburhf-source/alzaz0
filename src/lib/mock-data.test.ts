import { beforeEach, describe, expect, it } from "vitest";

import {
  addMockProduct,
  addMockReturn,
  addMockSupplier,
  createMockPurchase,
  getMockInvoices,
  getMockSuppliers,
  recordMockSupplierPayment,
  saveMockInvoices,
  saveMockReturns,
} from "./mock-data";
import type { InvoiceDetails } from "./sales-data";

function makeInvoice(): InvoiceDetails {
  return {
    sale: {
      id: "sale-return-test",
      invoice_no: 9001,
      created_at: "2026-12-18T10:00:00.000Z",
      payment_method: "cash",
      subtotal: 100,
      discount: 0,
      total: 100,
      paid_amount: 100,
      change_amount: 0,
      cashier_name: "الكاشير",
      customer_id: null,
      customer_name: null,
      customer_phone: null,
    },
    items: [
      {
        id: "sale-item-1",
        product_id: "custom-return-test",
        product_name: "خدمة تجريبية",
        unit: "خدمة",
        unit_price: 100,
        unit_cost: 0,
        quantity: 1,
        line_total: 100,
        returned_quantity: 0,
      },
    ],
    returns: [],
    refunded: 0,
  };
}

describe("local invoice returns", () => {
  beforeEach(() => {
    localStorage.clear();
    saveMockInvoices([makeInvoice()]);
    saveMockReturns([]);
  });

  it("rejects quantities greater than the remaining sold quantity without changing the invoice", () => {
    expect(() =>
      addMockReturn(
        "sale-return-test",
        [{ sale_item_id: "sale-item-1", quantity: 2 }],
        "تجربة",
        "الكاشير",
      ),
    ).toThrow("أكبر من المتبقي");

    expect(getMockInvoices()[0]?.items[0]?.returned_quantity).toBe(0);
  });

  it("rejects sale item IDs that do not belong to the selected invoice", () => {
    expect(() =>
      addMockReturn(
        "sale-return-test",
        [{ sale_item_id: "other-invoice-item", quantity: 1 }],
        "تجربة",
        "الكاشير",
      ),
    ).toThrow("لا ينتمي إلى الفاتورة");

    expect(getMockInvoices()[0]?.refunded).toBe(0);
  });

  it("records a valid return once and preserves the original sale item ID", () => {
    const result = addMockReturn(
      "sale-return-test",
      [{ sale_item_id: "sale-item-1", quantity: 1 }],
      "تجربة",
      "الكاشير",
    );

    expect(result.total).toBe(100);
    expect(getMockInvoices()[0]?.items[0]?.returned_quantity).toBe(1);
    expect(getMockInvoices()[0]?.returns[0]?.items[0]?.sale_item_id).toBe("sale-item-1");
    expect(getMockInvoices()[0]?.refunded).toBe(100);
  });
});

describe("local supplier purchase and payment accounting", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("records an advance payment exactly once when a purchase is created", () => {
    addMockSupplier({
      id: "supplier-test",
      name: "مورد الاختبار",
      company: "",
      phone: null,
      notes: "",
      is_active: true,
      purchases_count: 0,
      purchases_total: 0,
      paid_total: 0,
      balance: 0,
      last_purchase_at: null,
    });
    const product = addMockProduct({
      name: "منتج اختبار",
      barcode: null,
      category_id: null,
      price: 30,
      cost: 20,
      unit: "قطعة",
      min_stock: 0,
      stock: 0,
    });

    const purchase = createMockPurchase({
      supplierId: "supplier-test",
      items: [{ product_id: product.id, quantity: 1, unit_cost: 20 }],
      paid: 10,
      method: "cash",
      supplierRef: "TEST-1",
      invoiceDate: "2026-12-18",
      notes: "",
    });

    const supplier = getMockSuppliers().find((item) => item.id === "supplier-test");
    expect(purchase.remaining).toBe(10);
    expect(supplier).toMatchObject({
      purchases_total: 20,
      paid_total: 10,
      balance: 10,
    });
  });

  it("blocks an additional supplier payment above the outstanding balance", () => {
    addMockSupplier({
      id: "supplier-overpay",
      name: "مورد",
      company: "",
      phone: null,
      notes: "",
      is_active: true,
      purchases_count: 1,
      purchases_total: 50,
      paid_total: 40,
      balance: 10,
      last_purchase_at: null,
    });

    expect(() =>
      recordMockSupplierPayment("supplier-overpay", 10.01, "cash", "دفعة زائدة"),
    ).toThrow("أكبر من الرصيد المستحق");
    expect(getMockSuppliers().find((item) => item.id === "supplier-overpay")?.paid_total).toBe(40);
  });
});
