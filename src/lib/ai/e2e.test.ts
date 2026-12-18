import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LivAiEngine } from "@/lib/ai/engine";
import { getModuleGuide, resolveGuideForElement } from "@/lib/ai/guide-knowledge";
import { getLensActionsForTarget, resolveLensTarget } from "@/lib/ai/lens";
import {
  DEFAULT_LENS_SETTINGS,
  getLensSettings,
  resetLensSettings,
  saveLensSettings,
} from "@/lib/ai/lens-settings";
import { getAiAuditLog, getPermittedAiCapabilities } from "@/lib/ai/permissions";
import { buildContextualSuggestions } from "@/lib/ai/suggestions";
import type { AiApplicationContext } from "@/lib/ai/types";
import type { AppRole } from "@/lib/navigation";
import { addToCart, cartSubtotal, discountAmount, paymentBreakdown } from "@/lib/pos";
import { getPeriodRange } from "@/lib/reports-data";

function makeCtx(
  roles: AppRole[],
  overrides: Partial<AiApplicationContext> = {},
): AiApplicationContext {
  return {
    route: "/pos",
    module: "pos",
    pageTitle: "نقطة البيع",
    staff: {
      id: `staff-${roles[0] ?? "user"}`,
      fullName: roles.includes("admin") ? "المالك" : "كاشير",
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

function createE2EQueryClient(): QueryClient {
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
        stock: 3,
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
        stock: 2,
        min_stock: 4,
        is_active: true,
        category_id: "c1",
      },
      {
        id: "p3",
        name: "ماكينة قهوة",
        barcode: "1003",
        unit: "قطعة",
        price: 1200,
        cost: 900,
        stock: 12,
        min_stock: 2,
        is_active: true,
        category_id: "c2",
      },
    ],
  );
  const range30 = getPeriodRange("30d");
  qc.setQueryData(["financial-report", range30.from, range30.to], {
    grossSales: 50000,
    returnsTotal: 0,
    netSales: 50000,
    totalCost: 35000,
    netProfit: 15000,
    invoiceCount: 100,
    paymentBreakdown: [{ method: "cash", amount: 50000, count: 100 }],
    topProducts: [
      { productId: "p1", name: "قهوة تركي", qty: 45, revenue: 6750 },
      { productId: "p2", name: "شاي أخضر", qty: 12, revenue: 960 },
    ],
    daily: [],
    cashiers: [],
    recentInvoices: [],
  });
  return qc;
}

describe("LIV AI Phase 4 End-to-End Scenarios (Tests A–J)", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("Test A: Calculation — Calculate a 15% discount on 800 EGP", async () => {
    const engine = new LivAiEngine({ queryClient: createE2EQueryClient() });
    const res = await engine.processMessage({
      message: "Calculate a 15% discount on 800 EGP.",
      appContext: makeCtx(["cashier"]),
    });
    expect(res.ok).toBe(true);
    expect(res.structured?.kind).toBe("calculation");
    if (res.structured?.kind === "calculation") {
      expect(res.structured.result).toBe(680);
    }
  });

  it("Test B: Product Search — Find all products priced below 200 EGP", async () => {
    const engine = new LivAiEngine({ queryClient: createE2EQueryClient() });
    const res = await engine.processMessage({
      message: "Find all products priced below 200 EGP.",
      appContext: makeCtx(["cashier"]),
    });
    expect(res.ok).toBe(true);
    expect(res.reply).toContain("قهوة تركي");
    expect(res.reply).toContain("شاي أخضر");
    expect(res.reply).not.toContain("ماكينة قهوة");
  });

  it("Test C: Inventory — Show products with stock below 5", async () => {
    const engine = new LivAiEngine({ queryClient: createE2EQueryClient() });
    const res = await engine.processMessage({
      message: "Show products with stock below 5.",
      appContext: makeCtx(["cashier"]),
    });
    expect(res.ok).toBe(true);
    expect(res.reply).toContain("قهوة تركي");
    expect(res.reply).toContain("شاي أخضر");
    expect(res.reply).not.toContain("ماكينة قهوة");
  });

  it("Test D: Invoice Context — Active invoice 'How much is the total?'", async () => {
    const engine = new LivAiEngine({ queryClient: createE2EQueryClient() });
    const ctx = makeCtx(["cashier"], {
      activeSlice: {
        module: "pos",
        pageTitle: "نقطة البيع",
        activeInvoice: {
          shiftId: "sh-1",
          itemCount: 2,
          lines: [{ productId: "p1", name: "قهوة تركي", unit: "كجم", price: 150, quantity: 2 }],
          subtotal: 300,
          discount: { mode: "amount", value: 25 },
          discountValue: 25,
          total: 275,
        },
        updatedAt: Date.now(),
      },
    });
    const res = await engine.processMessage({ message: "How much is the total?", appContext: ctx });
    expect(res.ok).toBe(true);
    expect(res.reply).toContain("275");
  });

  it("Test E: Follow-up Question — low stock -> which of them have the highest sales?", async () => {
    const engine = new LivAiEngine({ queryClient: createE2EQueryClient() });
    const adminCtx = makeCtx(["admin"]);

    const first = await engine.processMessage({
      message: "Show the products with low stock.",
      appContext: adminCtx,
    });
    expect(first.ok).toBe(true);

    const followUp = await engine.processMessage({
      message: "Which of them have the highest sales?",
      appContext: adminCtx,
      conversationId: first.conversationId,
    });
    expect(followUp.ok).toBe(true);
    expect(followUp.reply).toContain("قهوة تركي");
    expect(followUp.reply).toContain("45");
  });

  it("Test F: Lens — identifies product, resolves metadata by role, and builds suggestions", () => {
    const qc = createE2EQueryClient();
    const resolved = resolveLensTarget({ type: "product", id: "p1" }, qc, ["cashier"]);
    expect(resolved.title).toBe("قهوة تركي");
    expect(resolved.metadata.cost).toBeUndefined();
    expect(getLensActionsForTarget("product", ["cashier"]).length).toBeGreaterThan(0);

    const suggestions = buildContextualSuggestions(
      makeCtx(["cashier"], { module: "pos" }),
      resolved,
    );
    expect(suggestions.length).toBeGreaterThan(0);
  });

  it("Test G: Permissions — restricted cashier cannot access purchase costs or profit margins", async () => {
    const engine = new LivAiEngine({ queryClient: createE2EQueryClient() });
    const res = await engine.processMessage({
      message: "What are the purchase cost and profit margins?",
      appContext: makeCtx(["cashier"]),
    });
    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe("PERMISSION_DENIED");
  });

  it("Test H: Action Execution — preview, confirmation, POS bridge execution, and audit log", async () => {
    const engine = new LivAiEngine({ queryClient: createE2EQueryClient() });
    const addToCartSpy = vi.fn().mockReturnValue(true);
    const ctx = makeCtx(["cashier"]);

    const req = await engine.processMessage({
      message: "أضف قهوة تركي إلى الفاتورة",
      appContext: ctx,
      actionBridge: { addToCart: addToCartSpy },
    });
    expect(req.ok).toBe(true);
    expect(req.pendingConfirmation).toBeDefined();
    expect(addToCartSpy).not.toHaveBeenCalled();

    const confirmed = await engine.confirmAction({
      pending: req.pendingConfirmation!,
      appContext: ctx,
      conversationId: req.conversationId,
      actionBridge: { addToCart: addToCartSpy },
    });
    expect(confirmed.ok).toBe(true);
    expect(addToCartSpy).toHaveBeenCalledWith("p1", 1);

    const audit = getAiAuditLog();
    expect(
      audit.some(
        (a) => a.toolName === "addProductToInvoice" && a.confirmed && a.status === "executed",
      ),
    ).toBe(true);
  });

  it("Test I & J: Offline operation & existing POS calculation integrity", async () => {
    const engine = new LivAiEngine({ queryClient: createE2EQueryClient() });
    const offline = await engine.processMessage({
      message: "Calculate a 15% discount on 800 EGP.",
      appContext: makeCtx(["cashier"], { isOnline: false }),
    });
    expect(offline.ok).toBe(true);
    expect(offline.source).toBe("local");

    // Existing POS core flow integrity
    const added = addToCart(
      [],
      {
        id: "p1",
        name: "قهوة تركي",
        barcode: null,
        price: 150,
        stock: 3,
        unit: "كجم",
        is_active: true,
      },
      2,
    );
    expect(added.ok).toBe(true);
    if (added.ok) {
      const sub = cartSubtotal(added.lines);
      const disc = discountAmount(sub, { mode: "percent", value: 10 });
      const pay = paymentBreakdown("cash", sub - disc, 300);
      expect(sub).toBe(300);
      expect(disc).toBe(30);
      expect(pay.change).toBe(30);
    }
  });

  it("Test K: Natural fuzzy product query, shorthand discount, and direct Lens inspection", async () => {
    const engine = new LivAiEngine({ queryClient: createE2EQueryClient() });
    const ctx = makeCtx(["cashier"]);

    const priceAsk = await engine.processMessage({ message: "بكام القهوة؟", appContext: ctx });
    expect(priceAsk.ok).toBe(true);
    expect(priceAsk.reply).toContain("قهوة تركي");
    expect(priceAsk.reply).toContain("150");

    const shortCalc = await engine.processMessage({ message: "800 - 15%", appContext: ctx });
    expect(shortCalc.ok).toBe(true);
    expect(shortCalc.reply).toContain("680");

    const lensInspect = await engine.processMessage({
      message: "lens:inspect:product:p1",
      appContext: ctx,
    });
    expect(lensInspect.ok).toBe(true);
    expect(lensInspect.reply).toContain("قهوة تركي");
    expect(lensInspect.reply).not.toContain("التكلفة");
  });

  it("Test L: Rich chart analytics and hidden financial insights respect RBAC", async () => {
    const engine = new LivAiEngine({ queryClient: createE2EQueryClient() });

    const adminProfit = await engine.processMessage({
      message: "ملخص الأرباح",
      appContext: makeCtx(["admin"]),
    });
    expect(adminProfit.ok).toBe(true);
    expect(adminProfit.structured?.kind).toBe("chart");
    if (adminProfit.structured?.kind === "chart") {
      expect(adminProfit.structured.points.length).toBeGreaterThan(0);
      expect(adminProfit.structured.insights?.some((i) => i.label === "هامش الربح")).toBe(true);
    }

    const bestSelling = await engine.processMessage({
      message: "الأكثر مبيعاً",
      appContext: makeCtx(["admin"]),
    });
    expect(bestSelling.ok).toBe(true);
    expect(bestSelling.structured?.kind).toBe("chart");
  });

  it("Test M: Unified Lens actions deliver distinct entity-specific analytics and respect Lens settings", async () => {
    const qc = createE2EQueryClient();
    const engine = new LivAiEngine({ queryClient: qc });
    const adminCtx = makeCtx(["admin"]);

    // 1. Discount simulation returns chart payload with discount tiers
    const discountRes = await engine.processMessage({
      message: "lens:action:calc-discount:product:p1",
      appContext: adminCtx,
    });
    expect(discountRes.ok).toBe(true);
    expect(discountRes.reply).toContain("محاكاة شرائح الخصم");
    expect(discountRes.structured?.kind).toBe("chart");

    // 2. Stock reorder returns reorder metrics
    const reorderRes = await engine.processMessage({
      message: "lens:action:check-reorder:stock-quantity:p2",
      appContext: adminCtx,
    });
    expect(reorderRes.ok).toBe(true);
    expect(reorderRes.reply).toContain("تقييم إعادة الطلب");
    expect(reorderRes.structured?.kind).toBe("metrics");

    // 3. Statistic KPI for profit returns profit metrics (not daily sales!)
    const profitKpi = await engine.processMessage({
      message: "lens:action:explain-kpi:statistic:today-profit",
      appContext: adminCtx,
    });
    expect(profitKpi.ok).toBe(true);
    expect(profitKpi.reply).toContain("تحليل مؤشر الأرباح");
    expect(profitKpi.structured?.kind).toBe("metrics");

    // 4. Privacy setting hides cost even for admin
    saveLensSettings({ ...DEFAULT_LENS_SETTINGS, privacyHideCost: true });
    expect(getLensSettings().privacyHideCost).toBe(true);
    const resolvedHidden = resolveLensTarget({ type: "product", id: "p1" }, qc, ["admin"]);
    expect(resolvedHidden.metadata["cost"]).toBeUndefined();

    resetLensSettings();
    expect(getLensSettings().privacyHideCost).toBe(false);
  });

  it("Test N: Interactive Reference Guide explains pages, buttons, and open dialogs for beginners", async () => {
    const engine = new LivAiEngine({ queryClient: createE2EQueryClient() });
    const guideReply = await engine.processMessage({
      message: "دليل الصفحة",
      appContext: makeCtx(["cashier"], { module: "pos", pageTitle: "نقطة البيع" }),
    });
    expect(guideReply.ok).toBe(true);
    expect(guideReply.reply).toContain("الكتاب المرجعي");
    expect(guideReply.reply).toContain("إتمام عملية الدفع");

    const modGuide = getModuleGuide("inventory");
    expect(modGuide.items.some((i) => i.id === "inv-split")).toBe(true);

    const btn = document.createElement("button");
    btn.textContent = "عرض / مخزن";
    const resolved = resolveGuideForElement(btn, "inventory");
    expect(resolved.id).toBe("inv-split");
    expect(resolved.impact).toContain("المعروض");
  });
});
