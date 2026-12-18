import { beforeEach, describe, expect, it } from "vitest";

import {
  createMockPurchase,
  getMockSupplierPayments,
  getMockSuppliers,
} from "./mock-data";

describe("mock purchase accounting", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("counts the initial supplier payment exactly once", () => {
    const supplierBefore = getMockSuppliers().find((supplier) => supplier.id === "sup-1");
    expect(supplierBefore).toBeDefined();

    const result = createMockPurchase({
      supplierId: supplierBefore!.id,
      items: [{ product_id: "prod-1", quantity: 10, unit_cost: 40 }],
      paid: 300,
      method: "cash",
      supplierRef: "TEST-001",
      invoiceDate: "2026-12-18",
      notes: "اختبار محاسبي",
    });

    const supplierAfter = getMockSuppliers().find((supplier) => supplier.id === "sup-1");
    expect(result).toEqual({ purchase_no: 201, total: 400, remaining: 100 });
    expect(supplierAfter).toMatchObject({
      purchases_count: 15,
      purchases_total: 48900,
      paid_total: 45300,
      balance: 3600,
    });
    expect(getMockSupplierPayments("sup-1")).toHaveLength(1);
    expect(getMockSupplierPayments("sup-1")[0]?.amount).toBe(300);
  });
});
