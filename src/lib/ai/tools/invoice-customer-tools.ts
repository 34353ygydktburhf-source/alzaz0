import { z } from "zod";
import { defineAiTool } from "@/lib/ai/tool-registry";
import {
  customerActivityQuery,
  customerSummariesQuery,
  defaultInvoiceRange,
  invoiceDetailsQuery,
  invoicesQuery,
} from "@/lib/sales-data";

export const searchInvoicesTool = defineAiTool({
  name: "searchInvoices",
  description: "البحث عن الفواتير برقم الفاتورة أو اسم العميل أو طريقة الدفع أو النطاق الزمني",
  category: "invoices",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({
    query: z.string().optional(),
    paymentMethod: z.enum(["cash", "card", "wallet", "instapay", "transfer", "credit"]).optional(),
    from: z.string().optional(),
    to: z.string().optional(),
    limit: z.number().int().min(1).max(50).optional(),
  }),
  execute: async (input, ctx) => {
    const fallbackRange = defaultInvoiceRange();
    const range = {
      from: input.from ?? fallbackRange.from,
      to: input.to ?? fallbackRange.to,
    };
    const rows = await ctx.queryClient.ensureQueryData(
      invoicesQuery(range, ctx.appContext.staff?.id),
    );
    const q = input.query?.trim().toLowerCase().replace(/^#/, "") ?? "";

    const matched = rows.filter((inv) => {
      if (input.paymentMethod && inv.payment_method !== input.paymentMethod) return false;
      if (!q) return true;
      return (
        String(inv.invoice_no) === q ||
        (inv.customer_name ?? "").toLowerCase().includes(q) ||
        (inv.customer_phone ?? "").includes(q)
      );
    });

    return {
      ok: true,
      data: {
        range,
        totalMatched: matched.length,
        items: matched.slice(0, input.limit ?? 20),
      },
    };
  },
});

export const getInvoiceDetailsTool = defineAiTool({
  name: "getInvoiceDetails",
  description: "استرجاع التفاصيل الكاملة لفاتورة محددة برقمها",
  category: "invoices",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({
    invoiceNo: z.number().int().positive().optional(),
  }),
  execute: async (input, ctx) => {
    const invoiceNo = input.invoiceNo ?? ctx.appContext.activeSlice?.selectedInvoiceNo ?? undefined;
    if (!invoiceNo) {
      return { ok: false, error: "يرجى تحديد رقم الفاتورة المطلوبة." };
    }
    const details = await ctx.queryClient.ensureQueryData(
      invoiceDetailsQuery(invoiceNo, ctx.appContext.staff?.id),
    );
    if (!details) {
      return { ok: false, error: `لم يتم العثور على الفاتورة #${invoiceNo}.` };
    }
    return { ok: true, data: details };
  },
});

export const getInvoiceItemsTool = defineAiTool({
  name: "getInvoiceItems",
  description: "استرجاع بنود الأصناف داخل فاتورة محددة",
  category: "invoices",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({
    invoiceNo: z.number().int().positive().optional(),
  }),
  execute: async (input, ctx) => {
    const invoiceNo = input.invoiceNo ?? ctx.appContext.activeSlice?.selectedInvoiceNo ?? undefined;
    if (!invoiceNo) return { ok: false, error: "يرجى تحديد رقم الفاتورة." };
    const details = await ctx.queryClient.ensureQueryData(
      invoiceDetailsQuery(invoiceNo, ctx.appContext.staff?.id),
    );
    if (!details) return { ok: false, error: `الفاتورة #${invoiceNo} غير موجودة.` };
    return { ok: true, data: { invoiceNo, items: details.items } };
  },
});

export const getInvoiceSummaryTool = defineAiTool({
  name: "getInvoiceSummary",
  description: "ملخص إجمالي وخصم ومدفوعات ومرتجعات فاتورة محددة",
  category: "invoices",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({
    invoiceNo: z.number().int().positive().optional(),
  }),
  execute: async (input, ctx) => {
    const invoiceNo = input.invoiceNo ?? ctx.appContext.activeSlice?.selectedInvoiceNo ?? undefined;
    if (!invoiceNo) return { ok: false, error: "يرجى تحديد رقم الفاتورة." };
    const details = await ctx.queryClient.ensureQueryData(
      invoiceDetailsQuery(invoiceNo, ctx.appContext.staff?.id),
    );
    if (!details) return { ok: false, error: `الفاتورة #${invoiceNo} غير موجودة.` };
    return {
      ok: true,
      data: {
        invoiceNo: details.sale.invoice_no,
        createdAt: details.sale.created_at,
        subtotal: details.sale.subtotal,
        discount: details.sale.discount,
        total: details.sale.total,
        paid: details.sale.paid_amount,
        paymentMethod: details.sale.payment_method,
        itemCount: details.items.length,
        returnsCount: details.returns.length,
      },
    };
  },
});

export const getInvoiceHistoryTool = defineAiTool({
  name: "getInvoiceHistory",
  description: "سجل المرتجعات والتعديلات المرتبطة بفاتورة محددة",
  category: "invoices",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({
    invoiceNo: z.number().int().positive().optional(),
  }),
  execute: async (input, ctx) => {
    const invoiceNo = input.invoiceNo ?? ctx.appContext.activeSlice?.selectedInvoiceNo ?? undefined;
    if (!invoiceNo) return { ok: false, error: "يرجى تحديد رقم الفاتورة." };
    const details = await ctx.queryClient.ensureQueryData(
      invoiceDetailsQuery(invoiceNo, ctx.appContext.staff?.id),
    );
    if (!details) return { ok: false, error: `الفاتورة #${invoiceNo} غير موجودة.` };
    return {
      ok: true,
      data: {
        invoiceNo: details.sale.invoice_no,
        createdAt: details.sale.created_at,
        returns: details.returns,
      },
    };
  },
});

export const searchCustomersTool = defineAiTool({
  name: "searchCustomers",
  description: "البحث عن العملاء بالاسم أو رقم الهاتف أو تصفية أصحاب الرصيد الآجل",
  category: "customers",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({
    query: z.string().optional(),
    onlyWithBalance: z.boolean().optional(),
    limit: z.number().int().min(1).max(50).optional(),
  }),
  execute: async (input, ctx) => {
    const customers = await ctx.queryClient.ensureQueryData(customerSummariesQuery);
    const q = input.query?.trim().toLowerCase() ?? "";
    const matched = customers.filter((c) => {
      if (input.onlyWithBalance && c.balance <= 0) return false;
      if (!q) return true;
      return c.name.toLowerCase().includes(q) || (c.phone ?? "").includes(q);
    });
    return {
      ok: true,
      data: {
        totalMatched: matched.length,
        items: matched.slice(0, input.limit ?? 20),
      },
    };
  },
});

export const getCustomerDetailsTool = defineAiTool({
  name: "getCustomerDetails",
  description: "استرجاع بيانات وملخص حساب عميل محدد",
  category: "customers",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({
    customerId: z.string().optional(),
    query: z.string().optional(),
  }),
  execute: async (input, ctx) => {
    const customers = await ctx.queryClient.ensureQueryData(customerSummariesQuery);
    const targetId =
      input.customerId ?? ctx.appContext.activeSlice?.selectedCustomerId ?? undefined;
    const q = input.query?.trim().toLowerCase();
    const found = customers.find(
      (c) =>
        (targetId && c.id === targetId) ||
        (q && (c.name.toLowerCase().includes(q) || (c.phone ?? "").includes(q))),
    );
    if (!found) return { ok: false, error: "لم يتم العثور على العميل المطلوب." };
    return { ok: true, data: found };
  },
});

export const getCustomerHistoryTool = defineAiTool({
  name: "getCustomerHistory",
  description: "استرجاع سجل النشاط والمدفوعات والفواتير لعميل محدد",
  category: "customers",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({
    customerId: z.string().optional(),
  }),
  execute: async (input, ctx) => {
    const customerId =
      input.customerId ?? ctx.appContext.activeSlice?.selectedCustomerId ?? undefined;
    if (!customerId) return { ok: false, error: "يرجى تحديد العميل." };
    const activity = await ctx.queryClient.ensureQueryData(customerActivityQuery(customerId));
    return { ok: true, data: { customerId, entries: activity } };
  },
});

export const getCustomerInvoicesTool = defineAiTool({
  name: "getCustomerInvoices",
  description: "استرجاع فواتير عميل محدد من سجل نشاطه",
  category: "customers",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({
    customerId: z.string().optional(),
  }),
  execute: async (input, ctx) => {
    const customerId =
      input.customerId ?? ctx.appContext.activeSlice?.selectedCustomerId ?? undefined;
    if (!customerId) return { ok: false, error: "يرجى تحديد العميل." };
    const activity = await ctx.queryClient.ensureQueryData(customerActivityQuery(customerId));
    const invoices = activity.filter((a) => a.kind === "sale");
    return { ok: true, data: { customerId, invoices } };
  },
});

export const getOutstandingBalanceTool = defineAiTool({
  name: "getOutstandingBalance",
  description: "فحص الرصيد الآجل المستحق لعميل محدد أو إجمالي أرصدة العملاء",
  category: "customers",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({
    customerId: z.string().optional(),
  }),
  execute: async (input, ctx) => {
    const customers = await ctx.queryClient.ensureQueryData(customerSummariesQuery);
    const targetId =
      input.customerId ?? ctx.appContext.activeSlice?.selectedCustomerId ?? undefined;
    if (targetId) {
      const found = customers.find((c) => c.id === targetId);
      if (!found) return { ok: false, error: "لم يتم العثور على العميل." };
      return { ok: true, data: { customerId: found.id, name: found.name, balance: found.balance } };
    }
    const withDue = customers.filter((c) => c.balance > 0);
    const totalDue = withDue.reduce((sum, c) => sum + c.balance, 0);
    return {
      ok: true,
      data: {
        customersWithDueCount: withDue.length,
        totalDue,
        topDueCustomers: withDue.slice(0, 10),
      },
    };
  },
});

export const INVOICE_AND_CUSTOMER_TOOLS = [
  searchInvoicesTool,
  getInvoiceDetailsTool,
  getInvoiceItemsTool,
  getInvoiceSummaryTool,
  getInvoiceHistoryTool,
  searchCustomersTool,
  getCustomerDetailsTool,
  getCustomerHistoryTool,
  getCustomerInvoicesTool,
  getOutstandingBalanceTool,
];
