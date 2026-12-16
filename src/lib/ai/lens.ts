import type { QueryClient } from "@tanstack/react-query";

import type { Product } from "@/lib/catalog";
import { formatMoney } from "@/lib/format";
import type { AppRole } from "@/lib/navigation";
import { hasRolePermission } from "@/lib/permissions";
import type { CustomerSummary, InvoiceRow, SupplierSummary } from "@/lib/sales-data";
import { getLensSettings } from "@/lib/ai/lens-settings";
import type {
  AiLensAction,
  AiLensResolvedEntity,
  AiLensTarget,
  AiSemanticType,
} from "@/lib/ai/types";

export type LensActionId =
  | "inspect-stock"
  | "analyze-sales"
  | "calc-discount"
  | "check-reorder"
  | "summarize-invoice"
  | "check-returns"
  | "item-pricing"
  | "customer-history"
  | "supplier-balance"
  | "summarize-report"
  | "explain-kpi"
  | "explain-element";

/**
 * Generates safe, non-sensitive semantic DOM attributes for LIV Lens discovery.
 * Never embeds sensitive fields (costs, profits, balances) into DOM attributes.
 */
export function livEntityProps(type: AiSemanticType, id: string | number, label?: string) {
  return {
    "data-liv-entity": type,
    "data-liv-id": String(id),
    ...(label ? { "data-liv-label": label } : {}),
  } as const;
}

/** Finds the nearest semantic LIV Lens target from any DOM element. */
export function findClosestLivTarget(
  element: Element | null,
  respectSettings = true,
): AiLensTarget | null {
  if (!element) return null;
  const host = element.closest("[data-liv-entity]");
  if (!host) return null;
  const type = host.getAttribute("data-liv-entity") as AiSemanticType | null;
  const id = host.getAttribute("data-liv-id");
  const label = host.getAttribute("data-liv-label") ?? undefined;
  if (!type || !id) return null;
  if (respectSettings) {
    const settings = getLensSettings();
    if (settings.enabledEntities[type] === false) return null;
  }
  return label ? { type, id, label } : { type, id };
}

/** Resolves a semantic Lens target into an authorized entity summary using cached app queries. */
export function resolveLensTarget(
  target: AiLensTarget,
  queryClient: QueryClient,
  roles: AppRole[],
): AiLensResolvedEntity {
  const settings = getLensSettings();

  if (
    target.type === "product" ||
    target.type === "product-price" ||
    target.type === "stock-quantity"
  ) {
    const products = queryClient.getQueryData<Product[]>(["products"]) ?? [];
    const p = products.find((item) => item.id === target.id);
    if (!p) {
      return { target, title: target.label ?? "منتج غير محمل", authorized: true, metadata: {} };
    }
    const canSeeCost = hasRolePermission(roles, "manage_products") && !settings.privacyHideCost;
    const margin = p.price > 0 ? Math.round(((p.price - p.cost) / p.price) * 100) : 0;
    const subtitle =
      target.type === "product-price"
        ? `السعر: ${formatMoney(p.price)}${canSeeCost ? ` · هامش الربح: ${margin}%` : ""}`
        : target.type === "stock-quantity"
          ? `المتوفر: ${p.stock} ${p.unit} · الحد الأدنى: ${p.min_stock} ${p.unit}`
          : `السعر: ${formatMoney(p.price)} · المخزون: ${p.stock} ${p.unit}`;

    return {
      target,
      title: p.name,
      subtitle,
      authorized: true,
      metadata: {
        price: p.price,
        stock: p.stock,
        minStock: p.min_stock,
        unit: p.unit,
        ...(canSeeCost ? { cost: p.cost, marginPercent: margin } : {}),
      },
    };
  }

  if (target.type === "customer") {
    const customers = queryClient.getQueryData<CustomerSummary[]>(["customers"]) ?? [];
    const c = customers.find((item) => item.id === target.id);
    return {
      target,
      title: c?.name ?? target.label ?? `عميل #${target.id}`,
      ...(c
        ? {
            subtitle: `المشتريات: ${formatMoney(c.purchases_total)} (${c.purchases_count} فاتورة) · الآجل: ${formatMoney(c.balance)}`,
          }
        : {}),
      authorized: true,
      metadata: c
        ? { purchasesCount: c.purchases_count, totalSpent: c.purchases_total, balance: c.balance }
        : {},
    };
  }

  if (target.type === "supplier") {
    const authorized = hasRolePermission(roles, "manage_suppliers");
    const suppliers = queryClient.getQueryData<SupplierSummary[]>(["suppliers"]) ?? [];
    const s = suppliers.find((item) => item.id === target.id);
    return {
      target,
      title: s?.name ?? target.label ?? `مورد #${target.id}`,
      ...(authorized && s
        ? {
            subtitle: `المشتريات: ${formatMoney(s.purchases_total)} · المستحق: ${formatMoney(s.balance)}`,
          }
        : {}),
      authorized,
      metadata: authorized && s ? { totalPurchases: s.purchases_total, balance: s.balance } : {},
    };
  }

  if (target.type === "invoice" || target.type === "invoice-item") {
    const invoices = queryClient.getQueryData<InvoiceRow[]>(["invoices"]) ?? [];
    const inv = invoices.find((i) => String(i.invoice_no) === target.id || i.id === target.id);
    return {
      target,
      title: target.label ?? `فاتورة #${inv?.invoice_no ?? target.id}`,
      subtitle: inv
        ? `الإجمالي: ${formatMoney(inv.total)} · الدفع: ${inv.payment_method}`
        : "تفاصيل الفاتورة",
      authorized: true,
      metadata: inv
        ? { invoiceNo: inv.invoice_no, total: inv.total, paymentMethod: inv.payment_method }
        : {},
    };
  }

  if (target.type === "report" || target.type === "statistic") {
    const authorized = hasRolePermission(roles, "view_reports") || target.type === "statistic";
    return {
      target,
      title: target.label ?? (target.type === "report" ? "تقرير مالي" : "مؤشر لوحة التحكم"),
      subtitle: target.type === "report" ? "تحليل مالي مفصل" : `مؤشر: ${target.id}`,
      authorized,
      metadata: { metricId: target.id },
    };
  }

  return { target, title: target.label ?? target.id, authorized: true, metadata: {} };
}

/** Returns structural Lens actions filtered by the user's role permissions. */
export function getLensActionsForTarget(type: AiSemanticType, roles: AppRole[]): AiLensAction[] {
  const candidates: Record<AiSemanticType, Array<AiLensAction & { id: LensActionId }>> = {
    product: [
      { id: "inspect-stock", label: "فحص المخزون والربحية", executionMode: "local" },
      {
        id: "analyze-sales",
        label: "تحليل مبيعات المنتج",
        requiredPermission: "view_reports",
        executionMode: "local",
      },
      { id: "calc-discount", label: "محاكاة شرائح الخصم", executionMode: "local" },
    ],
    "product-price": [
      { id: "calc-discount", label: "محاكاة الخصم والربحية", executionMode: "local" },
      { id: "inspect-stock", label: "فحص بيانات المنتج", executionMode: "local" },
    ],
    "stock-quantity": [
      {
        id: "check-reorder",
        label: "تقدير حد إعادة الطلب",
        requiredPermission: "manage_inventory",
        executionMode: "local",
      },
      { id: "inspect-stock", label: "حالة المخزون التفصيلية", executionMode: "local" },
    ],
    invoice: [
      { id: "summarize-invoice", label: "ملخص وبنود الفاتورة", executionMode: "local" },
      {
        id: "check-returns",
        label: "فحص المرتجعات والأهلية",
        requiredPermission: "returns",
        executionMode: "local",
      },
    ],
    "invoice-item": [
      { id: "item-pricing", label: "تفاصيل تسعير البند", executionMode: "local" },
      { id: "summarize-invoice", label: "ملخص الفاتورة", executionMode: "local" },
    ],
    customer: [
      { id: "customer-history", label: "تحليل سجل العميل والرصيد", executionMode: "local" },
    ],
    supplier: [
      {
        id: "supplier-balance",
        label: "تحليل حساب ومشتريات المورد",
        requiredPermission: "manage_suppliers",
        executionMode: "local",
      },
    ],
    report: [
      {
        id: "summarize-report",
        label: "تلخيص وتحليل التقرير",
        requiredPermission: "view_reports",
        executionMode: "local",
      },
    ],
    statistic: [{ id: "explain-kpi", label: "تفسير ومقارنة المؤشر", executionMode: "local" }],
  };

  const items = candidates[type] ?? [];
  const withExplain: Array<AiLensAction & { id: LensActionId }> = [
    ...items,
    { id: "explain-element", label: "شرح العنصر (دليل المبتدئين)", executionMode: "local" },
  ];

  return withExplain.filter(
    (a) => !a.requiredPermission || hasRolePermission(roles, a.requiredPermission),
  );
}
