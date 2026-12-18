import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it } from "vitest";
import {
  calculateDiscount,
  calculateMarkup,
  calculatePercentage,
  calculateProfitMargin,
  calculateRemainingAmount,
  calculateTotal,
} from "@/lib/ai/calculator";
import { LivAiEngine } from "@/lib/ai/engine";
import { getAiAuditLog, getPermittedAiCapabilities } from "@/lib/ai/permissions";
import { AiProviderManager, type AiProviderAdapter } from "@/lib/ai/provider";
import type { AiApplicationContext } from "@/lib/ai/types";
import type { AppRole } from "@/lib/navigation";
import { getPeriodRange } from "@/lib/reports-data";
import { loginAsMockRole } from "@/lib/mock-auth";
import { saveMockInvoices } from "@/lib/mock-data";
import type { InvoiceDetails } from "@/lib/sales-data";

function makeContext(
  roles: AppRole[],
  overrides: Partial<AiApplicationContext> = {},
): AiApplicationContext {
  return {
    route: "/pos",
    module: "pos",
    pageTitle: "نقطة البيع",
    staff: {
      id: `staff-${roles[0] ?? "user"}`,
      fullName: roles.includes("admin") ? "مدير النظام" : "كاشير الصباح",
      primaryRole: roles[0] ?? null,
      roles,
      permittedCapabilities: getPermittedAiCapabilities(roles),
    },
    activeSlice: null,
    isOnline: true,
    capturedAt: Date.now(),
    ...overrides,
  };
}

function seedQueryClient(): QueryClient {
  const qc = new QueryClient();
  qc.setQueryData(
    ["products"],
    [
      {
        id: "p1",
        name: "قهوة تركي",
        barcode: "1001",
        unit: "كجم",
        price: 150,
        cost: 90,
        stock: 25,
        min_stock: 5,
        is_active: true,
        category_id: "c1",
      },
      {
        id: "p2",
        name: "شاي أخضر",
        barcode: "1002",
        unit: "علبة",
        price: 80,
        cost: 50,
        stock: 0,
        min_stock: 3,
        is_active: true,
        category_id: "c1",
      },
      {
        id: "p3",
        name: "آلة إسبريسو",
        barcode: "1003",
        unit: "قطعة",
        price: 3500,
        cost: 2800,
        stock: 2,
        min_stock: 1,
        is_active: true,
        category_id: "c2",
      },
    ],
  );

  qc.setQueryData(["invoice", 1024], {
    id: "sale-1024",
    invoice_no: 1024,
    created_at: "2026-11-24T10:00:00Z",
    subtotal: 300,
    discount: 30,
    total: 270,
    paid: 300,
    payment_method: "cash",
    items: [
      { id: "si-1", product_id: "p1", name: "قهوة تركي", quantity: 2, price: 150, total: 300 },
    ],
    returns: [],
  });

  qc.setQueryData(["sales", "today"], { count: 12, total: 4850 });

  const range30 = getPeriodRange("30d");
  qc.setQueryData(["financial-report", range30.from, range30.to], {
    grossSales: 25000,
    returnsTotal: 500,
    netSales: 24500,
    totalCost: 16000,
    netProfit: 8500,
    invoiceCount: 95,
    paymentBreakdown: [{ method: "cash", amount: 20000, count: 80 }],
    topProducts: [{ productId: "p3", name: "آلة إسبريسو", qty: 10, revenue: 35000 }],
    daily: [],
    cashiers: [],
    recentInvoices: [],
  });

  return qc;
}

describe("LIV AI Phase 3 Engine & Core Services", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("performs deterministic financial and mathematical calculations", () => {
    expect(
      calculateTotal({ items: [{ price: 50, quantity: 3 }], discountPercent: 10 }).result,
    ).toBe(135);
    expect(calculatePercentage({ amount: 400, percent: 15 }).result).toBe(60);
    expect(calculateDiscount({ amount: 500, kind: "percent", value: 20 }).result).toBe(400);
    expect(calculateMarkup({ cost: 100, markupPercent: 25 }).result).toBe(125);
    expect(calculateRemainingAmount({ total: 145, paid: 200 }).details.change).toBe(55);
    expect(calculateProfitMargin({ price: 200, cost: 150 }).result).toBe(25);
  });

  it("validates tool inputs and rejects invalid parameters", async () => {
    const qc = seedQueryClient();
    const engine = new LivAiEngine({ queryClient: qc });
    const res = await engine.registry.execute(
      "calculateDiscount",
      { amount: -50, kind: "percent", value: 10 },
      { queryClient: qc, appContext: makeContext(["admin"]) },
    );
    expect(res.ok).toBe(false);
    expect(res.deniedReason).toBe("VALIDATION_ERROR");
  });

  it("supports product search and follow-up 'only available' filtering", async () => {
    const qc = seedQueryClient();
    const engine = new LivAiEngine({ queryClient: qc });
    const ctx = makeContext(["cashier"]);

    const first = await engine.processMessage({
      message: "اعرض المنتجات أقل من 200 جنيه",
      appContext: ctx,
    });
    expect(first.ok).toBe(true);
    expect(first.source).toBe("local");
    expect(first.reply).toContain("قهوة تركي");
    expect(first.reply).toContain("شاي أخضر");

    const followUp = await engine.processMessage({
      message: "اعرض المتاح فقط",
      appContext: ctx,
      conversationId: first.conversationId,
    });
    expect(followUp.ok).toBe(true);
    expect(followUp.reply).toContain("قهوة تركي");
    expect(followUp.reply).not.toContain("شاي أخضر");
  });

  it("retrieves invoice details and handles missing records gracefully", async () => {
    loginAsMockRole("cashier", "كاشير الاختبار", "cashier@test.local");
    const invoice: InvoiceDetails = {
      sale: {
        id: "sale-1024",
        invoice_no: 1024,
        created_at: "2026-11-24T10:00:00.000Z",
        payment_method: "cash",
        subtotal: 300,
        discount: 30,
        total: 270,
        paid_amount: 300,
        change_amount: 30,
        cashier_name: "كاشير الاختبار",
        customer_id: null,
        customer_name: null,
        customer_phone: null,
      },
      items: [
        {
          id: "si-1",
          product_id: "p1",
          product_name: "قهوة تركي",
          unit: "كجم",
          unit_price: 150,
          unit_cost: 90,
          quantity: 2,
          line_total: 300,
          returned_quantity: 0,
        },
      ],
      returns: [],
      refunded: 0,
    };
    saveMockInvoices([invoice]);
    const qc = seedQueryClient();
    // The invoice query cache must use the current InvoiceDetails shape (sale + items + returns).
    qc.setQueryData(["invoice", 1024], invoice);
    const engine = new LivAiEngine({ queryClient: qc });
    const ctx = makeContext(["cashier"]);

    const found = await engine.processMessage({ message: "فاتورة #1024", appContext: ctx });
    expect(found.ok).toBe(true);
    expect(found.reply).toContain("1024");
    expect(found.reply).toContain("270");

    const missing = await engine.registry.execute(
      "getInvoiceDetails",
      { invoiceNo: 999999 },
      { queryClient: qc, appContext: ctx },
    );
    expect(missing.ok).toBe(false);
  });

  it("enforces role permissions and blocks unauthorized financial access", async () => {
    const qc = seedQueryClient();
    const engine = new LivAiEngine({ queryClient: qc });

    const cashierProfit = await engine.processMessage({
      message: "عايز ملخص الأرباح",
      appContext: makeContext(["cashier"]),
    });
    expect(cashierProfit.ok).toBe(false);
    expect(cashierProfit.errorCode).toBe("PERMISSION_DENIED");

    const adminProfit = await engine.processMessage({
      message: "عايز ملخص الأرباح",
      appContext: makeContext(["admin"]),
    });
    expect(adminProfit.ok).toBe(true);
    expect(adminProfit.reply).toContain("8,500");

    const cashierSearch = await engine.registry.execute(
      "searchProducts",
      { query: "قهوة" },
      { queryClient: qc, appContext: makeContext(["cashier"]) },
    );
    const items = (cashierSearch.data as { items: Array<{ cost?: number }> }).items;
    expect(items[0]?.cost).toBeUndefined();
  });

  it("executes multi-step reasoning for low sales + high inventory", async () => {
    const qc = seedQueryClient();
    const engine = new LivAiEngine({ queryClient: qc });
    const res = await engine.processMessage({
      message: "اعرض المنتجات اللي مبيعاتها قليلة ومخزونها عالي",
      appContext: makeContext(["admin"]),
    });
    expect(res.ok).toBe(true);
    expect(res.toolsUsed).toEqual(["getBestSellingProducts", "searchProducts"]);
    expect(res.reply).toContain("قهوة تركي");
    expect(res.reply).toContain("الحقائق المسترجعة");
  });

  it("rejects empty/unauthenticated requests and handles cloud provider failure without faking", async () => {
    const qc = seedQueryClient();
    const failingProvider: AiProviderAdapter = {
      id: "mock-failing",
      isAvailable: async () => false,
      complete: async () => ({
        ok: false,
        providerId: "mock-failing",
        model: "none",
        errorCode: "CREDENTIALS_MISSING",
        errorMessage: "مفتاح LOVABLE_API_KEY غير مضبوط.",
      }),
    };
    const engine = new LivAiEngine({
      queryClient: qc,
      providerManager: new AiProviderManager(failingProvider),
    });

    const empty = await engine.processMessage({
      message: "   ",
      appContext: makeContext(["admin"]),
    });
    expect(empty.ok).toBe(false);
    expect(empty.errorCode).toBe("EMPTY_MESSAGE");

    const unauth = await engine.processMessage({
      message: "مبيعات اليوم",
      appContext: makeContext(["admin"], { staff: null }),
    });
    expect(unauth.ok).toBe(false);
    expect(unauth.errorCode).toBe("UNAUTHENTICATED");

    const cloudFail = await engine.processMessage({
      message: "اقترح لي خطة تسويق لرمضان",
      appContext: makeContext(["admin"]),
    });
    expect(cloudFail.ok).toBe(false);
    expect(cloudFail.source).toBe("error");
    expect(cloudFail.errorCode).toBe("CREDENTIALS_MISSING");
  });

  it("preserves local operations offline, enforces confirmation on mutations, and writes audit logs", async () => {
    const qc = seedQueryClient();
    const engine = new LivAiEngine({ queryClient: qc });
    const offlineCtx = makeContext(["cashier"], { isOnline: false });

    const offlineSales = await engine.processMessage({
      message: "مبيعات اليوم",
      appContext: offlineCtx,
    });
    expect(offlineSales.ok).toBe(true);
    expect(offlineSales.source).toBe("local");

    const unconfirmed = await engine.registry.execute(
      "addProductToInvoice",
      { productId: "p1", quantity: 1 },
      { queryClient: qc, appContext: offlineCtx, confirmed: false },
    );
    expect(unconfirmed.ok).toBe(false);
    expect(unconfirmed.requiresConfirmation).toBe(true);

    const failedNoBridge = await engine.registry.execute(
      "addProductToInvoice",
      { productId: "p1", quantity: 1 },
      { queryClient: qc, appContext: offlineCtx, confirmed: true },
    );
    expect(failedNoBridge.ok).toBe(false);

    const audit = getAiAuditLog();
    expect(audit.some((e) => e.toolName === "addProductToInvoice" && e.status === "failed")).toBe(
      true,
    );
  });
});
