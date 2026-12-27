import { beforeEach, describe, expect, it } from "vitest";

import {
  addMockProduct,
  addMockReturn,
  addMockSupplier,
  addMockShiftSale,
  getAllMockSales,
  deleteMockInvoiceCompletely,
  deleteMockReturn,
  getMockProducts,
  getMockReturns,
  getMockCancelledInvoices,
  getMockCancelledReturns,
  createMockPurchase,
  getMockInvoices,
  getMockSuppliers,
  recordMockSupplierPayment,
  saveMockInvoices,
  saveMockReturns,
} from "./mock-data";
import { getDamagedGoods } from "./damaged-goods";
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

function makeStockInvoice(productId: string, invoiceNo: number): InvoiceDetails {
  return {
    sale: {
      id: `sale-stock-${invoiceNo}`,
      invoice_no: invoiceNo,
      created_at: new Date().toISOString(),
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
        id: `sale-item-${invoiceNo}`,
        product_id: productId,
        product_name: "منتج مخزني",
        unit: "قطعة",
        unit_price: 100,
        unit_cost: 60,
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

  it("reverses stock and invoice totals when a normal return is deleted", () => {
    const product = addMockProduct({
      name: "منتج إلغاء المرتجع",
      barcode: null,
      category_id: null,
      price: 100,
      cost: 60,
      unit: "قطعة",
      min_stock: 0,
      stock: 4,
    });
    saveMockInvoices([makeStockInvoice(product.id, 9101)]);

    const returned = addMockReturn(
      "sale-stock-9101",
      [{ sale_item_id: "sale-item-9101", quantity: 1 }],
      "مرتجع عادي",
      "الكاشير",
    );
    expect(getMockProducts().find((item) => item.id === product.id)?.stock).toBe(5);

    const result = deleteMockReturn(returned.return_id);

    expect(result.ok).toBe(true);
    expect(getMockProducts().find((item) => item.id === product.id)?.stock).toBe(4);
    expect(getMockInvoices()[0]?.items[0]?.returned_quantity).toBe(0);
    expect(getMockInvoices()[0]?.refunded).toBe(0);
    expect(getMockReturns()).toHaveLength(0);
  });

  it("archives legacy shift sales that do not have full invoice line details", () => {
    addMockShiftSale("legacy-shift", {
      id: "legacy-sale-9104",
      invoice_no: 9104,
      payment_method: "cash",
      total: 75,
      created_at: "2026-12-20T10:00:00.000Z",
    });

    const result = deleteMockInvoiceCompletely(
      "legacy-sale-9104",
      "مدير المحل",
      "مراجعة فاتورة قديمة",
    );

    expect(result.ok).toBe(true);
    expect(result.invoiceNo).toBe(9104);
    expect(getAllMockSales()).toHaveLength(0);
    expect(getMockCancelledInvoices()).toHaveLength(1);
    expect(getMockCancelledInvoices()[0]).toMatchObject({
      id: "legacy-sale-9104",
      cancelledBy: "مدير المحل",
      reason: "مراجعة فاتورة قديمة",
      status: "cancelled",
      invoice: {
        sale: { invoice_no: 9104, total: 75 },
        items: [],
      },
    });
  });

  it("preserves a cancelled return as an audit record before reversing the original return", () => {
    const product = addMockProduct({
      name: "منتج مرتجع محفوظ للمراجعة",
      barcode: null,
      category_id: null,
      price: 100,
      cost: 60,
      unit: "قطعة",
      min_stock: 0,
      stock: 4,
    });
    saveMockInvoices([makeStockInvoice(product.id, 9103)]);

    const returned = addMockReturn(
      "sale-stock-9103",
      [{ sale_item_id: "sale-item-9103", quantity: 1 }],
      "مرتجع سليم",
      "الكاشير",
    );
    const deleted = deleteMockReturn(returned.return_id, "مدير المحل");

    expect(deleted.ok).toBe(true);
    expect(getMockCancelledReturns()).toHaveLength(1);
    expect(getMockCancelledReturns()[0]).toMatchObject({
      id: returned.return_id,
      invoiceNo: 9103,
      returnNo: returned.return_no,
      cancelledBy: "مدير المحل",
      status: "cancelled",
      invoice: { sale: { invoice_no: 9103 } },
    });
    expect(getMockProducts().find((item) => item.id === product.id)?.stock).toBe(4);
    expect(getMockInvoices()[0]?.returns).toHaveLength(0);
  });

  it("restores defective-return stock and removes damage when the whole invoice is deleted", () => {
    const product = addMockProduct({
      name: "منتج حذف فاتورة بهالك",
      barcode: null,
      category_id: null,
      price: 100,
      cost: 60,
      unit: "قطعة",
      min_stock: 0,
      stock: 4,
    });
    saveMockInvoices([makeStockInvoice(product.id, 9102)]);

    addMockReturn(
      "sale-stock-9102",
      [{ sale_item_id: "sale-item-9102", quantity: 1 }],
      "عيب تصنيع",
      "الكاشير",
    );
    expect(getDamagedGoods().some((item) => item.invoiceNo === 9102)).toBe(true);
    expect(getMockProducts().find((item) => item.id === product.id)?.stock).toBe(4);

    const result = deleteMockInvoiceCompletely("sale-stock-9102");

    expect(result.ok).toBe(true);
    expect(getMockProducts().find((item) => item.id === product.id)?.stock).toBe(5);
    expect(getDamagedGoods().some((item) => item.invoiceNo === 9102)).toBe(false);
    expect(getMockInvoices()).toHaveLength(0);
    expect(getMockReturns()).toHaveLength(0);
    expect(getMockCancelledInvoices()).toHaveLength(1);
    expect(getMockCancelledInvoices()[0]).toMatchObject({
      id: "sale-stock-9102",
      cancelledBy: "إدارة النظام",
      invoice: { sale: { invoice_no: 9102 } },
    });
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
