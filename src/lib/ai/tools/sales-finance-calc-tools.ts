import { z } from "zod";
import {
  calculateDiscount,
  calculateMarkup,
  calculatePercentage,
  calculateProfitMargin,
  calculateRemainingAmount,
  calculateTotal,
} from "@/lib/ai/calculator";
import { defineAiTool } from "@/lib/ai/tool-registry";
import { productsQuery } from "@/lib/catalog";
import { round2 } from "@/lib/pos";
import { openShiftQuery, shiftSalesQuery, todaySalesQuery } from "@/lib/pos-data";
import { financialReportQuery, getPeriodRange } from "@/lib/reports-data";
import { invoiceDetailsQuery, shiftCashMovesQuery } from "@/lib/sales-data";

export const getDailySalesTool = defineAiTool({
  name: "getDailySales",
  description: "ملخص مبيعات اليوم الحالي (عدد الفواتير والإجمالي)",
  category: "sales",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({}),
  execute: async (_input, ctx) => {
    const today = await ctx.queryClient.ensureQueryData(todaySalesQuery);
    return { ok: true, data: today };
  },
});

export const getMonthlySalesTool = defineAiTool({
  name: "getMonthlySales",
  description: "ملخص مبيعات الشهر الحالي من التقارير المالية",
  category: "sales",
  executionMode: "local",
  requiredPermission: "view_reports",
  requiresConfirmation: false,
  inputSchema: z.object({}),
  execute: async (_input, ctx) => {
    const range = getPeriodRange("month");
    const report = await ctx.queryClient.ensureQueryData(financialReportQuery(range));
    return {
      ok: true,
      data: {
        range,
        netSales: report.netSales,
        grossSales: report.grossSales,
        refunds: report.refunds,
        invoiceCount: report.invoiceCount,
      },
    };
  },
});

export const getSalesSummaryTool = defineAiTool({
  name: "getSalesSummary",
  description: "ملخص المبيعات وتوزيع طرق الدفع لفترة محددة",
  category: "sales",
  executionMode: "local",
  requiredPermission: "view_reports",
  requiresConfirmation: false,
  inputSchema: z.object({
    period: z.enum(["today", "7d", "30d", "month"]).optional(),
  }),
  execute: async (input, ctx) => {
    const period = input.period ?? "7d";
    const range = getPeriodRange(period);
    const report = await ctx.queryClient.ensureQueryData(financialReportQuery(range));
    return {
      ok: true,
      data: {
        period,
        range,
        grossSales: report.grossSales,
        refunds: report.refunds,
        netSales: report.netSales,
        invoiceCount: report.invoiceCount,
        paymentBreakdown: report.paymentBreakdown,
      },
    };
  },
});

export const compareSalesPeriodsTool = defineAiTool({
  name: "compareSalesPeriods",
  description: "مقارنة صافي المبيعات وعدد الفواتير بين فترتين زمنيتين",
  category: "sales",
  executionMode: "local",
  requiredPermission: "view_reports",
  requiresConfirmation: false,
  inputSchema: z.object({
    firstPeriod: z.enum(["today", "7d", "30d", "month"]),
    secondPeriod: z.enum(["today", "7d", "30d", "month"]),
  }),
  execute: async (input, ctx) => {
    const [first, second] = await Promise.all([
      ctx.queryClient.ensureQueryData(financialReportQuery(getPeriodRange(input.firstPeriod))),
      ctx.queryClient.ensureQueryData(financialReportQuery(getPeriodRange(input.secondPeriod))),
    ]);
    const diff = round2(first.netSales - second.netSales);
    const diffPercent = second.netSales > 0 ? round2((diff / second.netSales) * 100) : null;
    return {
      ok: true,
      data: {
        firstPeriod: {
          period: input.firstPeriod,
          netSales: first.netSales,
          invoiceCount: first.invoiceCount,
        },
        secondPeriod: {
          period: input.secondPeriod,
          netSales: second.netSales,
          invoiceCount: second.invoiceCount,
        },
        difference: diff,
        differencePercent: diffPercent,
      },
    };
  },
});

export const getAverageInvoiceValueTool = defineAiTool({
  name: "getAverageInvoiceValue",
  description: "حساب متوسط قيمة الفاتورة خلال فترة محددة",
  category: "sales",
  executionMode: "local",
  requiredPermission: "view_reports",
  requiresConfirmation: false,
  inputSchema: z.object({
    period: z.enum(["today", "7d", "30d", "month"]).optional(),
  }),
  execute: async (input, ctx) => {
    const period = input.period ?? "30d";
    const report = await ctx.queryClient.ensureQueryData(
      financialReportQuery(getPeriodRange(period)),
    );
    const avg = report.invoiceCount > 0 ? round2(report.netSales / report.invoiceCount) : 0;
    return {
      ok: true,
      data: {
        period,
        netSales: report.netSales,
        invoiceCount: report.invoiceCount,
        averageInvoiceValue: avg,
      },
    };
  },
});

export const getExpensesSummaryTool = defineAiTool({
  name: "getExpensesSummary",
  description: "ملخص المصروفات التشغيلية (يتحقق من دعم قاعدة البيانات الحالية)",
  category: "financial",
  executionMode: "local",
  requiredPermission: "view_reports",
  requiresConfirmation: false,
  inputSchema: z.object({}),
  execute: async () => {
    return {
      ok: false,
      error:
        "وحدة المصروفات غير مرتبطة بجدول مصروفات منفصل في قاعدة البيانات الحالية؛ المتاح حالياً هو حركات درج النقدية والمشتريات وتقارير الأرباح.",
    };
  },
});

export const getCashRegisterSummaryTool = defineAiTool({
  name: "getCashRegisterSummary",
  description: "ملخص درج النقدية والوردية المفتوحة الحالية",
  category: "financial",
  executionMode: "local",
  requiredPermission: "pos",
  requiresConfirmation: false,
  inputSchema: z.object({}),
  execute: async (_input, ctx): Promise<any> => {
    const shift = await ctx.queryClient.ensureQueryData(openShiftQuery);
    if (!shift) {
      return { ok: true, data: { hasOpenShift: false, message: "لا توجد وردية مفتوحة حالياً." } };
    }
    const [sales, moves] = await Promise.all([
      ctx.queryClient.ensureQueryData(shiftSalesQuery(shift.id)),
      ctx.queryClient.ensureQueryData(shiftCashMovesQuery(shift.id)),
    ]);
    const cashSales = round2(
      sales.filter((s) => s.payment_method === "cash").reduce((a, s) => a + s.total, 0),
    );
    const expectedCash = round2(
      shift.opening_cash + cashSales + moves.cashCollections - moves.cashRefunds,
    );
    return {
      ok: true,
      data: {
        hasOpenShift: true,
        shiftId: shift.id,
        openingCash: shift.opening_cash,
        cashSales,
        cashCollections: moves.cashCollections,
        cashRefunds: moves.cashRefunds,
        expectedCash,
      },
    };
  },
});

export const getProfitSummaryTool = defineAiTool({
  name: "getProfitSummary",
  description: "ملخص التكلفة وصافي الربح لفترة محددة (يتطلب صلاحية التقارير)",
  category: "financial",
  executionMode: "local",
  requiredPermission: "view_reports",
  requiresConfirmation: false,
  inputSchema: z.object({
    period: z.enum(["today", "7d", "30d", "month"]).optional(),
  }),
  execute: async (input, ctx) => {
    const period = input.period ?? "30d";
    const range = getPeriodRange(period);
    const report = await ctx.queryClient.ensureQueryData(financialReportQuery(range));
    return {
      ok: true,
      data: {
        period,
        range,
        netSales: report.netSales,
        estimatedCost: report.estimatedCost,
        netProfit: report.netProfit,
        profitMarginPercent:
          report.netSales > 0 ? round2((report.netProfit / report.netSales) * 100) : 0,
        costBasis: report.costBasis,
        profitInterpretation:
          report.costBasis === "current_product_cost"
            ? "تقديري: التكلفة مبنية على تكلفة المنتج الحالية، وليست تكلفة الشراء المحفوظة وقت البيع."
            : "تعتمد التكلفة على بيانات تكلفة الفاتورة عند توفرها، مع احتمال استخدام التكلفة الحالية لبعض الفواتير القديمة.",
      },
    };
  },
});

export const calculateTotalTool = defineAiTool({
  name: "calculateTotal",
  description: "حساب الإجمالي مع الخصم والضريبة بشكل حتمي",
  category: "calculations",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({
    items: z
      .array(z.object({ price: z.number().nonnegative(), quantity: z.number().positive() }))
      .optional(),
    subtotal: z.number().nonnegative().optional(),
    discountPercent: z.number().min(0).max(100).optional(),
    discountFixed: z.number().min(0).optional(),
    taxPercent: z.number().min(0).max(100).optional(),
  }),
  execute: async (input) => ({ ok: true, data: calculateTotal(input) }),
});

export const calculatePercentageTool = defineAiTool({
  name: "calculatePercentage",
  description: "حساب قيمة نسبة مئوية أو نسبة جزء من كل",
  category: "calculations",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({
    amount: z.number(),
    percent: z.number().optional(),
    whole: z.number().optional(),
  }),
  execute: async (input) => ({ ok: true, data: calculatePercentage(input) }),
});

export const calculateDiscountTool = defineAiTool({
  name: "calculateDiscount",
  description: "حساب قيمة الخصم والصافي بعد الخصم",
  category: "calculations",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({
    amount: z.number().nonnegative(),
    kind: z.enum(["percent", "fixed"]),
    value: z.number().min(0),
  }),
  execute: async (input) => ({ ok: true, data: calculateDiscount(input) }),
});

export const calculateMarkupTool = defineAiTool({
  name: "calculateMarkup",
  description: "حساب سعر البيع المقترح انطلاقاً من التكلفة ونسبة الإضافة",
  category: "calculations",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({
    cost: z.number().nonnegative(),
    markupPercent: z.number().min(0),
  }),
  execute: async (input) => ({ ok: true, data: calculateMarkup(input) }),
});

export const calculateRemainingAmountTool = defineAiTool({
  name: "calculateRemainingAmount",
  description: "حساب المبلغ المتبقي على العميل أو الباقي المطلوب رده",
  category: "calculations",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({
    total: z.number().nonnegative(),
    paid: z.number().nonnegative(),
  }),
  execute: async (input) => ({ ok: true, data: calculateRemainingAmount(input) }),
});

export const calculateProfitMarginTool = defineAiTool({
  name: "calculateProfitMargin",
  description: "حساب هامش الربح وقيمة الربح من السعر والتكلفة",
  category: "calculations",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({
    price: z.number().positive(),
    cost: z.number().nonnegative(),
  }),
  execute: async (input) => ({ ok: true, data: calculateProfitMargin(input) }),
});

const MODULE_ROUTES: Record<string, string> = {
  dashboard: "/dashboard",
  pos: "/pos",
  products: "/products",
  inventory: "/inventory",
  invoices: "/invoices",
  returns: "/returns",
  customers: "/customers",
  suppliers: "/suppliers",
  expenses: "/expenses",
  reports: "/reports",
  employees: "/employees",
  settings: "/settings",
};

export const navigateToModuleTool = defineAiTool({
  name: "navigateToModule",
  description: "الانتقال إلى وحدة أو شاشة محددة داخل التطبيق",
  category: "navigation",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({ module: z.string() }),
  execute: async (input, ctx) => {
    const route = MODULE_ROUTES[input.module];
    if (!route) return { ok: false, error: `الشاشة "${input.module}" غير معروفة.` };
    ctx.actionBridge?.navigate?.(route);
    return { ok: true, data: { route, navigated: Boolean(ctx.actionBridge?.navigate) } };
  },
});

export const openProductTool = defineAiTool({
  name: "openProduct",
  description: "فتح شاشة المنتجات على منتج محدد",
  category: "navigation",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({ productId: z.string() }),
  execute: async (input, ctx) => {
    ctx.actionBridge?.navigate?.("/products");
    return { ok: true, data: { route: "/products", productId: input.productId } };
  },
});

export const openInvoiceTool = defineAiTool({
  name: "openInvoice",
  description: "فتح شاشة الفواتير لرقم فاتورة محدد",
  category: "navigation",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({ invoiceNo: z.number().int().positive() }),
  execute: async (input, ctx) => {
    ctx.actionBridge?.navigate?.("/invoices");
    return { ok: true, data: { route: "/invoices", invoiceNo: input.invoiceNo } };
  },
});

export const openCustomerTool = defineAiTool({
  name: "openCustomer",
  description: "فتح شاشة العملاء لعميل محدد",
  category: "navigation",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({ customerId: z.string() }),
  execute: async (input, ctx) => {
    ctx.actionBridge?.navigate?.("/customers");
    return { ok: true, data: { route: "/customers", customerId: input.customerId } };
  },
});

export const addProductToInvoiceTool = defineAiTool({
  name: "addProductToInvoice",
  description: "إضافة منتج إلى الفاتورة النشطة في نقطة البيع",
  category: "actions",
  executionMode: "local",
  requiredPermission: "pos",
  requiresConfirmation: true,
  inputSchema: z.object({
    productId: z.string(),
    quantity: z.number().positive(),
  }),
  execute: async (input, ctx) => {
    const products = await ctx.queryClient.ensureQueryData(productsQuery);
    const product = products.find((p) => p.id === input.productId);
    if (!product || !product.is_active) {
      return { ok: false, error: "المنتج غير موجود أو غير نشط." };
    }
    if (product.stock < input.quantity) {
      return { ok: false, error: `الرصيد المتاح (${product.stock}) أقل من الكمية المطلوبة.` };
    }
    if (!ctx.actionBridge?.addToCart) {
      return { ok: false, error: "جسر سلة نقطة البيع غير متصل حالياً." };
    }
    const applied = ctx.actionBridge.addToCart(input.productId, input.quantity);
    if (!applied) return { ok: false, error: "تعذر إضافة المنتج إلى السلة." };
    return {
      ok: true,
      data: { productId: product.id, name: product.name, quantity: input.quantity },
    };
  },
});

export const updateInvoiceQuantityTool = defineAiTool({
  name: "updateInvoiceQuantity",
  description: "تعديل كمية صنف في الفاتورة النشطة",
  category: "actions",
  executionMode: "local",
  requiredPermission: "pos",
  requiresConfirmation: true,
  inputSchema: z.object({
    productId: z.string(),
    quantity: z.number().positive(),
  }),
  execute: async (input, ctx) => {
    if (!ctx.actionBridge?.updateCartQuantity) {
      return { ok: false, error: "جسر تعديل السلة غير متصل حالياً." };
    }
    const updated = ctx.actionBridge.updateCartQuantity(input.productId, input.quantity);
    if (!updated) return { ok: false, error: "الصنف غير موجود في الفاتورة النشطة." };
    return { ok: true, data: input };
  },
});

export const removeInvoiceItemTool = defineAiTool({
  name: "removeInvoiceItem",
  description: "حذف صنف من الفاتورة النشطة",
  category: "actions",
  executionMode: "local",
  requiredPermission: "pos",
  requiresConfirmation: true,
  inputSchema: z.object({ productId: z.string() }),
  execute: async (input, ctx) => {
    if (!ctx.actionBridge?.removeCartItem) {
      return { ok: false, error: "جسر حذف الصنف من السلة غير متصل حالياً." };
    }
    const removed = ctx.actionBridge.removeCartItem(input.productId);
    if (!removed) return { ok: false, error: "الصنف غير موجود في الفاتورة النشطة." };
    return { ok: true, data: input };
  },
});

export const prepareReturnTool = defineAiTool({
  name: "prepareReturn",
  description: "التحقق من أهلية فاتورة للمرتجع وتجهيز مسودة المرتجع",
  category: "actions",
  executionMode: "local",
  requiredPermission: "returns",
  requiresConfirmation: true,
  inputSchema: z.object({ invoiceNo: z.number().int().positive() }),
  execute: async (input, ctx) => {
    const details = await ctx.queryClient.ensureQueryData(invoiceDetailsQuery(input.invoiceNo));
    if (!details) return { ok: false, error: `الفاتورة #${input.invoiceNo} غير موجودة.` };
    return {
      ok: true,
      data: {
        invoiceNo: details.sale.invoice_no,
        saleId: details.sale.id,
        itemsCount: details.items.length,
        route: "/returns",
      },
    };
  },
});

export const prepareReportTool = defineAiTool({
  name: "prepareReport",
  description: "تجهيز تقرير مالي لفترة محددة",
  category: "actions",
  executionMode: "local",
  requiredPermission: "view_reports",
  requiresConfirmation: true,
  inputSchema: z.object({ period: z.enum(["today", "7d", "30d", "month"]) }),
  execute: async (input, ctx) => {
    const range = getPeriodRange(input.period);
    const report = await ctx.queryClient.ensureQueryData(financialReportQuery(range));
    return {
      ok: true,
      data: {
        period: input.period,
        range,
        summary: {
          netSales: report.netSales,
          netProfit: report.netProfit,
          invoiceCount: report.invoiceCount,
        },
      },
    };
  },
});

export const SALES_FINANCE_CALC_NAV_ACTION_TOOLS = [
  getDailySalesTool,
  getMonthlySalesTool,
  getSalesSummaryTool,
  compareSalesPeriodsTool,
  getAverageInvoiceValueTool,
  getExpensesSummaryTool,
  getCashRegisterSummaryTool,
  getProfitSummaryTool,
  calculateTotalTool,
  calculatePercentageTool,
  calculateDiscountTool,
  calculateMarkupTool,
  calculateRemainingAmountTool,
  calculateProfitMarginTool,
  navigateToModuleTool,
  openProductTool,
  openInvoiceTool,
  openCustomerTool,
  addProductToInvoiceTool,
  updateInvoiceQuantityTool,
  removeInvoiceItemTool,
  prepareReturnTool,
  prepareReportTool,
];
