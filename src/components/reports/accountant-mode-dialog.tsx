import {
  AlertTriangle,
  Boxes,
  Loader2,
  PackagePlus,
  ShoppingBag,
  Calculator,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Money } from "@/components/app/money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatNumber } from "@/lib/format";
import { getDamagedGoods } from "@/lib/damaged-goods";
import {
  getMockExpenses,
  getMockInvoices,
  getMockProducts,
  getMockReturns,
  getMockSupplierPurchases,
} from "@/lib/mock-data";
import { round2 } from "@/lib/pos";
import { calculatePeriodNetSales } from "@/lib/sales";
import { getProductDiscountLogs } from "@/lib/product-discounts";
import { getPeriodRange } from "@/lib/reports-data";
import { getStoredMockUser } from "@/lib/mock-auth";
import { collectReturnedQuantitiesByPeriod } from "@/lib/period-returns";

type SimplePeriod = "today" | "7d" | "month";

const PERIOD_LABELS: Record<SimplePeriod, string> = {
  today: "النهاردة",
  "7d": "آخر 7 أيام",
  month: "الشهر ده",
};

interface AccountantSummary {
  netSales: number;
  invoiceCount: number;
  totalCostOfSold: number;
  expenses: number;
  damagedLoss: number;
  refunds: number;
  discounts: number;
  productDiscounts: number;
  netProfit: number;
  purchasedQty: number;
  purchasedValue: number;
  purchaseInvoicesCount: number;
  inventoryQty: number;
  inventoryValue: number;
  topProductName: string | null;
  topProductProfit: number;
  usedCurrentCostFallback: boolean;
}

function dayStartIso(day: string, offsetDays = 0): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y ?? 2026, (m ?? 1) - 1, (d ?? 1) + offsetDays).toISOString();
}

function computeAccountantSummary(period: SimplePeriod): AccountantSummary {
  const range = getPeriodRange(period);
  const fromIso = dayStartIso(range.from);
  const toIso = dayStartIso(range.to, 1);

  const products = getMockProducts();
  const costByProduct = new Map<string, number>(
    products.map((p) => [p.id, Number(p.cost ?? 0)]),
  );

  const inventoryQty = round2(products.reduce((acc, p) => acc + Math.max(0, Number(p.stock ?? 0)), 0));
  const inventoryValue = round2(
    products.reduce(
      (acc, p) => acc + Math.max(0, Number(p.stock ?? 0)) * Math.max(0, Number(p.cost ?? 0)),
      0,
    ),
  );

  const allInvoices = getMockInvoices();
  const invoices = allInvoices.filter(
    (inv) => inv.sale.created_at >= fromIso && inv.sale.created_at < toIso,
  );
  const returns = getMockReturns().filter(
    (r) => r.created_at >= fromIso && r.created_at < toIso,
  );

  const returnedQtyInPeriod = collectReturnedQuantitiesByPeriod(
    allInvoices,
    fromIso,
    toIso,
  );
  const expensesList = getMockExpenses().filter(
    (e) => e.kind === "expense" && e.created_at >= fromIso && e.created_at < toIso,
  );

  const totalCollected = round2(
    invoices.reduce((acc, inv) => acc + Number(inv.sale.total ?? 0), 0),
  );
  const discounts = round2(
    invoices.reduce((acc, inv) => acc + Number(inv.sale.discount ?? 0), 0),
  );
  const productDiscounts = round2(
    getProductDiscountLogs()
      .filter((l) => l.created_at >= fromIso && l.created_at < toIso)
      .reduce((acc, l) => acc + l.discountAmount, 0),
  );
  const refunds = round2(returns.reduce((acc, r) => acc + Number(r.total ?? 0), 0));
  const expenses = round2(expensesList.reduce((acc, e) => acc + Number(e.amount ?? 0), 0));
  const damagedLoss = round2(
    getDamagedGoods()
      .filter((item) => item.created_at >= fromIso && item.created_at < toIso)
      .reduce((sum, item) => sum + (Number(item.totalCostLoss) || 0), 0),
  );
  const netSales = calculatePeriodNetSales(totalCollected, refunds);

  let totalCostOfSold = 0;
  let usedCurrentCostFallback = false;
  const profitByProduct = new Map<string, { name: string; profit: number }>();

  for (const inv of invoices) {
    for (const item of inv.items) {
      const qty = Number(item.quantity ?? 0);
      const returnedQty = returnedQtyInPeriod.get(item.id) ?? 0;
      const netQty = Math.max(0, qty - returnedQty);
      if (netQty <= 0) continue;

      if (item.unit_cost === undefined && item.product_id) {
        usedCurrentCostFallback = true;
      }
      const unitCost =
        item.unit_cost !== undefined
          ? Number(item.unit_cost)
          : item.product_id
            ? (costByProduct.get(item.product_id) ?? 0)
            : 0;
      const unitPrice = Number(item.unit_price ?? 0);
      // Book full sale cost, then reverse returned cost in the return period.
      const itemCost = round2(unitCost * qty);
      const itemRev = round2(
        qty > 0 && returnedQty > 0
          ? unitPrice * netQty
          : Number(item.line_total ?? unitPrice * netQty),
      );
      totalCostOfSold += itemCost;

      const key = item.product_id ?? item.product_name;
      const prev = profitByProduct.get(key) ?? { name: item.product_name, profit: 0 };
      profitByProduct.set(key, {
        name: item.product_name,
        profit: round2(prev.profit + (itemRev - itemCost)),
      });
    }
  }

  let returnCostInPeriod = 0;
  for (const invoice of allInvoices) {
    for (const item of invoice.items) {
      const returnedQty = returnedQtyInPeriod.get(item.id) ?? 0;
      if (returnedQty <= 0) continue;
      const unitCost =
        item.unit_cost !== undefined
          ? Number(item.unit_cost)
          : item.product_id
            ? (costByProduct.get(item.product_id) ?? 0)
            : 0;
      returnCostInPeriod = round2(returnCostInPeriod + unitCost * returnedQty);
    }
  }

  totalCostOfSold = round2(totalCostOfSold - returnCostInPeriod);
  const netProfit = round2(netSales - totalCostOfSold - expenses - damagedLoss);

  const purchases = getMockSupplierPurchases().filter((p) => {
    const day = (p.invoice_date || "").slice(0, 10);
    return day >= range.from && day <= range.to;
  });
  let purchasedQty = 0;
  let purchasedValue = 0;
  for (const pur of purchases) {
    purchasedValue += Number(pur.total ?? 0);
    for (const it of pur.items ?? []) {
      purchasedQty += Number(it.quantity ?? 0);
    }
  }
  purchasedQty = round2(purchasedQty);
  purchasedValue = round2(purchasedValue);

  let topProductName: string | null = null;
  let topProductProfit = 0;
  for (const row of profitByProduct.values()) {
    if (row.profit > topProductProfit) {
      topProductProfit = row.profit;
      topProductName = row.name;
    }
  }

  return {
    netSales,
    invoiceCount: invoices.length,
    totalCostOfSold,
    expenses,
    damagedLoss,
    refunds,
    discounts,
    productDiscounts,
    netProfit,
    purchasedQty,
    purchasedValue,
    purchaseInvoicesCount: purchases.length,
    inventoryQty,
    inventoryValue,
    topProductName,
    topProductProfit,
    usedCurrentCostFallback,
  };
}

export function AccountantModeDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const isLocalMode = Boolean(getStoredMockUser());
  const [period, setPeriod] = useState<SimplePeriod>("month");
  const [analyzing, setAnalyzing] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!open || !isLocalMode) return;
    setAnalyzing(true);
    const t = window.setTimeout(() => {
      setTick((n) => n + 1);
      setAnalyzing(false);
    }, 550);
    return () => window.clearTimeout(t);
  }, [open, period, isLocalMode]);

  const summary = useMemo(
    () => (open && isLocalMode ? computeAccountantSummary(period) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open, period, tick, isLocalMode],
  );

  const isProfit = (summary?.netProfit ?? 0) >= 0;
  const periodLabel = PERIOD_LABELS[period];

  if (!isLocalMode) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>وضع المحاسب</DialogTitle>
            <DialogDescription>
              هذا الملخص يعتمد حالياً على مخزن البيانات المحلي، ولم يتم ربطه بعد بحسابات Supabase السحابية.
            </DialogDescription>
          </DialogHeader>
          <div
            role="note"
            className="rounded-xl border border-warning/30 bg-warning/5 px-4 py-3 text-sm leading-7 text-muted-foreground"
          >
            لن نعرض أرقامًا محلية أو افتراضية على أنها حسابات المتجر السحابي. استخدم التقرير المالي الرئيسي
            إلى أن يتم ربط هذا الوضع بمصدر Supabase والتحقق من التكلفة التاريخية.
          </div>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            إغلاق
          </Button>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            <span className="flex size-8 items-center justify-center rounded-xl bg-blue-500/15 text-blue-600 dark:text-blue-400">
              <Calculator className="size-4.5" />
            </span>
            وضع المحاسب
            <Badge variant="secondary" className="text-[10px]">
              ملخص محلي
            </Badge>
          </DialogTitle>
          <DialogDescription>
            ملخص مبسط من البيانات المحفوظة محلياً على هذا الجهاز. تكلفة البضاعة القديمة قد تعتمد على تكلفة المنتج الحالية.
          </DialogDescription>
        </DialogHeader>

        {/* Period Switcher */}
        <div className="flex items-center gap-2">
          {(["today", "7d", "month"] as SimplePeriod[]).map((p) => (
            <Button
              key={p}
              type="button"
              size="sm"
              variant={period === p ? "default" : "secondary"}
              onClick={() => setPeriod(p)}
              className="rounded-full px-4 font-bold"
            >
              {PERIOD_LABELS[p]}
            </Button>
          ))}
        </div>

        {analyzing || !summary ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-surface-subtle/50 py-14 text-center">
            <div className="relative flex size-14 items-center justify-center rounded-2xl bg-blue-500/15 text-blue-600 dark:text-blue-400">
              <Calculator className="size-7 animate-pulse" />
            </div>
            <div className="flex items-center gap-2 text-sm font-bold text-foreground">
              <Loader2 className="size-4 animate-spin text-primary" />
              جارٍ حساب أرقام {periodLabel} من الفواتير الفعلية…
            </div>
            <p className="text-xs text-muted-foreground">
              بنجمع المبيعات، التكلفة، المرتجعات، المصروفات، والمشتريات
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {summary.usedCurrentCostFallback && (
              <div
                role="note"
                className="rounded-xl border border-warning/30 bg-warning/5 px-4 py-3 text-xs leading-6 text-muted-foreground"
              >
                تنبيه محاسبي: بعض الفواتير القديمة لا تحتوي على تكلفة الصنف وقت البيع؛ لذلك استُخدمت تكلفة المنتج الحالية
                لهذه البنود، وقد يختلف الربح التاريخي إذا تغيّرت التكلفة لاحقاً.
              </div>
            )}
            {/* 4 Plain-Arabic Answer Cards */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div
                className={`rounded-2xl border p-4 ${
                  isProfit
                    ? "border-emerald-500/30 bg-emerald-500/10"
                    : "border-destructive/40 bg-destructive/10"
                }`}
              >
                <div className="flex items-center justify-between text-xs font-bold">
                  <span
                    className={
                      isProfit
                        ? "text-emerald-700 dark:text-emerald-300"
                        : "text-destructive"
                    }
                  >
                    {isProfit ? `أنت كسبت كام ${periodLabel}؟` : `أنت خسرت كام ${periodLabel}؟`}
                  </span>
                  {isProfit ? (
                    <TrendingUp className="size-4 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <TrendingDown className="size-4 text-destructive" />
                  )}
                </div>
                <p
                  className={`mt-2 text-2xl font-extrabold num ${
                    isProfit
                      ? "text-emerald-700 dark:text-emerald-300"
                      : "text-destructive"
                  }`}
                >
                  <Money value={Math.abs(summary.netProfit)} />
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  صافي الربح بعد خصم تكلفة البضاعة والمصروفات
                </p>
              </div>

              <div className="rounded-2xl border border-border bg-surface-subtle/50 p-4">
                <div className="flex items-center justify-between text-xs font-bold text-foreground">
                  <span>أنت بعت بكام {periodLabel}؟</span>
                  <ShoppingBag className="size-4 text-primary" />
                </div>
                <p className="mt-2 text-2xl font-extrabold text-foreground num">
                  <Money value={summary.netSales} />
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  عدد الفواتير: {formatNumber(summary.invoiceCount)} فاتورة (بعد المرتجعات)
                </p>
              </div>

              <div className="rounded-2xl border border-border bg-surface-subtle/50 p-4">
                <div className="flex items-center justify-between text-xs font-bold text-foreground">
                  <span>صرفت أو خسرت كام؟</span>
                  <AlertTriangle className="size-4 text-amber-500" />
                </div>
                <p className="mt-2 text-2xl font-extrabold text-foreground num">
                  <Money value={round2(summary.expenses + summary.refunds)} />
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  مصروفات: {formatNumber(summary.expenses)} · مرتجعات:{" "}
                  {formatNumber(summary.refunds)} · خصومات فواتير: {formatNumber(summary.discounts)}
                  {summary.productDiscounts > 0
                    ? ` · خصومات أصناف: ${formatNumber(summary.productDiscounts)}`
                    : ""}
                </p>
              </div>

              <div className="rounded-2xl border border-border bg-surface-subtle/50 p-4">
                <div className="flex items-center justify-between text-xs font-bold text-foreground">
                  <span>حطيت بضاعة بكام {periodLabel}؟</span>
                  <PackagePlus className="size-4 text-blue-500" />
                </div>
                <p className="mt-2 text-2xl font-extrabold text-foreground num">
                  <Money value={summary.purchasedValue} />
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {summary.purchaseInvoicesCount > 0
                    ? `${formatNumber(summary.purchasedQty)} قطعة من ${formatNumber(summary.purchaseInvoicesCount)} فاتورة شراء`
                    : "مفيش فواتير شراء مسجلة في الفترة دي"}
                </p>
              </div>
            </div>

            {/* Plain-Arabic Bottom-Line Summary */}
            <div className="space-y-2 rounded-2xl border border-blue-500/25 bg-blue-500/5 p-4 text-sm leading-relaxed">
              <p className="flex items-center gap-2 font-bold text-blue-700 dark:text-blue-300">
                <Boxes className="size-4" />
                الخلاصة في كلمتين
              </p>
              <p className="text-foreground">
                {summary.invoiceCount === 0 && summary.refunds === 0 ? (
                  <>
                    لسه مفيش فواتير بيع مسجلة {periodLabel}. أول ما تبدأ تبيع، المحاسب
                    هيطلعلك صافي ربحك ومصروفاتك فوراً هنا.
                  </>
                ) : isProfit ? (
                  <>
                    أداءك كويس {periodLabel}: بعت بـ{" "}
                    <strong>{formatNumber(summary.netSales)}</strong>، تكلفة البضاعة اللي
                    اتباعت <strong>{formatNumber(summary.totalCostOfSold)}</strong>، وصرفت{" "}
                    <strong>{formatNumber(summary.expenses)}</strong>، وخسائر الهالك{" "}
                    <strong>{formatNumber(summary.damagedLoss)}</strong>، فصافي مكسبك{" "}
                    <strong className="text-emerald-700 dark:text-emerald-300">
                      {formatNumber(summary.netProfit)}
                    </strong>
                    .
                  </>
                ) : (
                  <>
                    خلي بالك {periodLabel}: المبيعات ({formatNumber(summary.netSales)}) أقل
                    من مجموع التكلفة ({formatNumber(summary.totalCostOfSold)}) والمصروفات (
                    {formatNumber(summary.expenses)})، ففي عجز قدره{" "}
                    <strong className="text-destructive">
                      {formatNumber(Math.abs(summary.netProfit))}
                    </strong>
                    .
                  </>
                )}
              </p>
              {summary.topProductName && (
                <p className="text-xs text-muted-foreground">
                  أكتر صنف كسبك {periodLabel}:{" "}
                  <strong className="text-foreground">{summary.topProductName}</strong>{" "}
                  (ربح {formatNumber(summary.topProductProfit)})
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                بضاعتك الموجودة حالياً في المخزن:{" "}
                <strong className="text-foreground">
                  {formatNumber(summary.inventoryQty)} قطعة
                </strong>{" "}
                بقيمة تكلفة{" "}
                <strong className="text-foreground">
                  {formatNumber(summary.inventoryValue)}
                </strong>
                .
              </p>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
