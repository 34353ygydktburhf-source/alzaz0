import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
  Award,
  Banknote,
  BarChart3,
  Calendar,
  DollarSign,
  Download,
  FileSpreadsheet,
  ListOrdered,
  Printer,
  Receipt,
  RefreshCw,
  Calculator,
  RotateCcw,
  Search,
  ShoppingBag,
  Trash2,
  TrendingDown,
  TrendingUp,
  Undo2,
  Users,
} from "lucide-react";
import React, { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { EmptyState } from "@/components/app/empty-state";
import { Money } from "@/components/app/money";
import { MetricInfo } from "@/components/app/metric-info";
import { PageHeader } from "@/components/app/page-header";
import { AccountantModeDialog } from "@/components/reports/accountant-mode-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatCompactNumber, formatDateTime, formatMoney, formatNumber } from "@/lib/format";
import { getStoredMockUser } from "@/lib/mock-auth";
import {
  getAllMockSalesRecordMap,
  resetAllMockSales,
  restoreMockSalesRecordMap,
} from "@/lib/mock-data";
import { PAYMENT_LABELS } from "@/lib/pos";
import { type ShiftSale } from "@/lib/pos-data";
import { resolveProductIcon } from "@/lib/product-icons";
import {
  exportReportToCsv,
  financialReportQuery,
  getPeriodRange,
  type ReportPeriod,
} from "@/lib/reports-data";
import type { DateRange } from "@/lib/sales-data";
import {
  clearSectionSnapshot,
  downloadJsonBackup,
  getSectionSnapshot,
  saveSectionSnapshot,
} from "@/lib/section-snapshots";
import { pageMeta } from "@/lib/seo";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/reports")({
  head: () => ({
    meta: pageMeta("التقارير المالية", "تقارير المبيعات والأرباح والمصروفات وتحليل الأداء."),
  }),
  component: ReportsPage,
});

const PERIOD_OPTIONS: { id: ReportPeriod; label: string }[] = [
  { id: "today", label: "اليوم" },
  { id: "7d", label: "آخر 7 أيام" },
  { id: "30d", label: "آخر 30 يوماً" },
  { id: "month", label: "هذا الشهر" },
  { id: "custom", label: "فترة مخصصة" },
];

const PAYMENT_COLORS: Record<string, string> = {
  cash: "#10B981",
  card: "#3B82F6",
  wallet: "#EF4444",
  instapay: "#7C3AED",
  transfer: "#0891B2",
  credit: "#F59E0B",
};

function ReportsPage() {
  const qc = useQueryClient();
  const [period, setPeriod] = useState<ReportPeriod>("30d");
  const [customRange, setCustomRange] = useState<DateRange>(() => getPeriodRange("30d"));
  const [viewMode, setViewMode] = useState<"charts" | "ledger">("charts");
  const [ledgerSearch, setLedgerSearch] = useState("");
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [accountantOpen, setAccountantOpen] = useState(false);
  const [snapshotTick, setSnapshotTick] = useState(0);

  const activeRange: DateRange = useMemo(() => {
    if (period === "custom") return customRange;
    return getPeriodRange(period);
  }, [period, customRange]);

  const {
    data: report,
    isLoading,
    isFetching,
    refetch,
  } = useQuery(financialReportQuery(activeRange));

  const savedSnapshot = useMemo(
    () => getSectionSnapshot<Record<string, ShiftSale[]>>("reports"),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [snapshotTick],
  );

  const topPaymentMethod = useMemo(() => {
    if (!report) return null;
    const sorted = [...report.paymentBreakdown].sort((a, b) => b.amount - a.amount);
    const top = sorted[0];
    return top && top.amount > 0 ? top : null;
  }, [report]);

  const handleRefresh = async () => {
    await refetch();
    toast.success("تم تحديث بيانات التقرير بأحدث العمليات");
  };

  const handleExport = () => {
    if (!report) return;
    exportReportToCsv(report, activeRange);
    toast.success("تم تصدير التقرير المالي بنجاح (ملف CSV متوافق مع Excel)");
  };

  const handleResetReports = () => {
    if (getStoredMockUser()) {
      const currentMap = getAllMockSalesRecordMap();
      saveSectionSnapshot("reports", "تصفير سجلات المبيعات والتقارير", currentMap);
      resetAllMockSales();
      setSnapshotTick((t) => t + 1);
      void qc.invalidateQueries({ queryKey: ["financial-report"] });
      void qc.invalidateQueries({ queryKey: ["sales"] });
      void qc.invalidateQueries({ queryKey: ["pos-shift"] });
      toast.success("تم تصفير سجلات التقارير مع حفظ نسخة احتياطية للاستعادة");
    } else {
      if (report) {
        saveSectionSnapshot("reports", "نسخة احتياطية من التقرير", report);
        setSnapshotTick((t) => t + 1);
      }
      toast.info(
        "تم حفظ نسخة احتياطية من التقرير محلياً. السجلات السحابية محمية في قاعدة البيانات.",
      );
    }
    setResetConfirmOpen(false);
  };

  const handleUndoReset = () => {
    const snap = getSectionSnapshot<Record<string, ShiftSale[]>>("reports");
    if (!snap) return;
    if (getStoredMockUser()) {
      restoreMockSalesRecordMap(snap.data);
      clearSectionSnapshot("reports");
      setSnapshotTick((t) => t + 1);
      void qc.invalidateQueries({ queryKey: ["financial-report"] });
      void qc.invalidateQueries({ queryKey: ["sales"] });
      void qc.invalidateQueries({ queryKey: ["pos-shift"] });
      toast.success("تم التراجع واستعادة كافة سجلات التقارير السابقة بنجاح");
    } else {
      clearSectionSnapshot("reports");
      setSnapshotTick((t) => t + 1);
      toast.success("تمت استعادة الحالة السابقة");
    }
  };

  const filteredLedgerInvoices = useMemo(() => {
    if (!report) return [];
    const q = ledgerSearch.trim().toLowerCase();
    if (!q) return report.recentInvoices;
    return report.recentInvoices.filter(
      (inv) =>
        String(inv.invoice_no).includes(q) ||
        inv.cashier_name.toLowerCase().includes(q) ||
        (PAYMENT_LABELS[inv.payment_method] ?? "").includes(q),
    );
  }, [report, ledgerSearch]);

  return (
    <div className="page-container space-y-5">
      {/* Header */}
      <PageHeader
        title="التقارير المالية والتحليلات"
        description={`متابعة الأرباح، المبيعات، طرق الدفع، وأفضل الأصناف (${activeRange.from} إلى ${activeRange.to})`}
        actions={
          <div className="flex items-center gap-1.5 shrink-0 print:hidden">
            <Button
              size="sm"
              onClick={() => setAccountantOpen(true)}
              className="gap-1.5 font-bold bg-blue-600 text-white hover:bg-blue-700"
              title="ملخص مبسط لأرباحك ومبيعاتك ومصروفاتك وبضاعتك بكلام عادي"
            >
              <Calculator className="size-3.5" />
              <span>وضع المحاسب</span>
            </Button>
            {/* Small Refresh Button */}
            <Button
              variant="outline"
              size="sm"
              onClick={handleRefresh}
              disabled={isFetching}
              title="تحديث التقارير بأحدث العمليات"
              className="gap-1.5 font-semibold"
            >
              <RefreshCw className={cn("size-3.5", isFetching && "animate-spin text-primary")} />
              <span className="hidden sm:inline">تحديث</span>
            </Button>

            {/* Section Undo Button (appears when a backup/reset snapshot exists) */}
            {savedSnapshot && (
              <Button
                variant="secondary"
                size="sm"
                onClick={handleUndoReset}
                className="gap-1.5 font-bold bg-warning/15 text-warning hover:bg-warning/25 border border-warning/30"
                title={`تراجع واستعادة (${savedSnapshot.label})`}
              >
                <Undo2 className="size-3.5" />
                <span>تراجع واستعادة</span>
              </Button>
            )}

            {/* Section Reset Button */}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setResetConfirmOpen(true)}
              className="gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive font-semibold"
              title="تصفير سجلات التقارير مع حفظ نسخة احتياطية"
            >
              <Trash2 className="size-3.5" />
              <span>تصفير</span>
            </Button>

            {report && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  downloadJsonBackup(`backup-reports-${activeRange.from}.json`, report);
                  toast.success("تم تنزيل نسخة احتياطية JSON من التقرير");
                }}
                title="تنزيل نسخة احتياطية من التقرير الحالي"
                className="gap-1.5 text-muted-foreground hover:text-foreground"
              >
                <Download className="size-3.5" />
                <span className="hidden lg:inline">نسخة احتياطية</span>
              </Button>
            )}

            <Button
              variant="secondary"
              size="sm"
              onClick={handleExport}
              disabled={!report || isLoading}
              className="gap-1.5 font-bold"
            >
              <FileSpreadsheet className="size-4 text-success" />
              <span className="hidden sm:inline">تصدير Excel</span>
            </Button>
            <Button
              variant="default"
              size="sm"
              onClick={() => window.print()}
              disabled={!report || isLoading}
              className="gap-1.5 font-bold"
            >
              <Printer className="size-4" />
              <span className="hidden sm:inline">طباعة</span>
            </Button>
          </div>
        }
      />

      {report && !report.costHistoryComplete && (
        <div role="alert" className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <p className="font-bold text-warning">تنبيه: سجل تكلفة البضاعة التاريخية غير مكتمل</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            توجد {report.uncostedCostLines} بنود بيع/مرتجع بلا تكلفة محفوظة وقت العملية، و{report.unitemizedSales} فواتير قديمة بلا تفاصيل أصناف كاملة.
            لا يستخدم التقرير تكلفة المنتج الحالية لتخمين التكلفة التاريخية؛ لذلك صافي الربح المعروض تقديري جزئي حتى تُراجع هذه السجلات.
          </p>
        </div>
      )}

      {/* Smart Period Selector & View Mode Toggle Bar */}
      <Card className="p-3 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={cn(
                  "rounded-xl px-3.5 py-1.5 text-xs font-bold transition-all",
                  period === opt.id
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "bg-surface-subtle text-muted-foreground hover:bg-surface hover:text-foreground border border-border/60",
                )}
              >
                {opt.label}
              </button>
            ))}

            {period === "custom" && (
              <div className="flex items-center gap-2 text-xs ms-2">
                <Calendar className="size-4 text-muted-foreground" />
                <Input
                  type="date"
                  value={customRange.from}
                  onChange={(e) => setCustomRange((r) => ({ ...r, from: e.target.value }))}
                  className="h-8 w-36 text-xs"
                />
                <span className="text-muted-foreground">إلى</span>
                <Input
                  type="date"
                  value={customRange.to}
                  onChange={(e) => setCustomRange((r) => ({ ...r, to: e.target.value }))}
                  className="h-8 w-36 text-xs"
                />
              </div>
            )}
          </div>

          {/* View Mode Switcher: Charts vs Full-Screen Ledger */}
          <div className="flex items-center rounded-xl border border-border bg-surface-subtle p-1 gap-1">
            <button
              type="button"
              onClick={() => setViewMode("charts")}
              className={cn(
                "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all",
                viewMode === "charts"
                  ? "bg-surface text-primary shadow-2xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <BarChart3 className="size-3.5" />
              <span>تقارير بيانية</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("ledger")}
              className={cn(
                "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all",
                viewMode === "ledger"
                  ? "bg-surface text-primary shadow-2xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <ListOrdered className="size-3.5" />
              <span>سجل كامل (ملء الشاشة)</span>
            </button>
          </div>
        </div>
      </Card>

      {/* Content */}
      {isLoading || !report ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-32 rounded-2xl" />
          ))}
        </div>
      ) : viewMode === "ledger" ? (
        /* ══════════════ FULL-SCREEN LEDGER VIEW ══════════════ */
        <div className="space-y-4 animate-in fade-in duration-200">
          {/* Compact Summary Strip */}
          <Card className="p-4 bg-surface-subtle/50">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
              <div>
                <span className="flex items-center gap-1 text-muted-foreground"><span>صافي المبيعات</span><MetricInfo title="صافي المبيعات" summary="قيمة المبيعات بعد خصم المبالغ التي تم ردها للعملاء خلال الفترة المحددة." formula="صافي المبيعات = إجمالي مبالغ فواتير البيع − قيمة المرتجعات المسجلة في الفترة." details={["إجمالي الفواتير يتضمن خصم الفاتورة بالفعل.", "تُطرح قيمة المرتجعات حسب تاريخ تسجيل المرتجع، وليس تاريخ الفاتورة الأصلية."]} example="فواتير بقيمة 5,000 جنيه ومرتجعات بقيمة 400 جنيه = صافي مبيعات 4,600 جنيه." /></span>
                <span className="text-lg font-black text-primary num">
                  <Money value={report.netSales} />
                </span>
              </div>
              <div>
                <span className="flex items-center gap-1 text-muted-foreground"><span>صافي الربح التقديري</span><MetricInfo title="صافي الربح التقديري" summary="تقدير لما تبقى بعد تكلفة البضاعة والمرتجعات والمصروفات والهالك." formula="صافي المبيعات − تكلفة البضاعة + تكلفة المرتجعات السليمة المستردة − المصروفات − خسارة الهالك + عمولات خدمات المحفظة والمكنة." details={["المرتجع التالف لا يعيد تكلفة البضاعة إلى الربح.", "قيمة خدمة المكنة أو المحفظة ليست ربحًا؛ تُضاف العمولة المسجلة فقط.", "تُحسب تكلفة المبيعات من لقطة تكلفة الوحدة المحفوظة في بند البيع، ولا تُستخدم تكلفة المنتج الحالية لتقدير تكلفة الفواتير التاريخية."]} example="صافي مبيعات 4,600 − تكلفة 3,000 + تكلفة مرتجع سليم 200 − مصروفات 300 − هالك 50 + عمولات 25 = ربح تقديري 1,475 جنيه." note="الرقم تقديري ويتأثر بدقة تسجيل تكاليف الشراء والمصروفات والهالك." /></span>
                <span className="text-lg font-black text-success num">
                  <Money value={report.netProfit} /> ({report.profitMargin}%)
                </span>
              </div>
              <div>
                <span className="flex items-center gap-1 text-muted-foreground"><span>تكلفة البضاعة المباعة</span><MetricInfo title="تكلفة البضاعة المباعة" summary="تكلفة شراء المنتجات التي دخلت في فواتير البيع خلال الفترة، قبل خصم أثر المرتجعات من هذا المؤشر." formula="تكلفة البضاعة المباعة = مجموع (كمية كل صنف مباع × تكلفة وحدته)." details={["قيمة المرتجعات النقدية تظهر في مؤشر مستقل.", "تكلفة المرتجع السليم المستردة تدخل في معادلة الربح بصورة منفصلة.", "في Supabase قد تكون التكلفة تقديرية اعتمادًا على التكلفة الحالية للمنتج."]} example="تم بيع 2 قطعة تكلفة الواحدة 100 جنيه و3 قطع تكلفة الواحدة 50 جنيهًا؛ تكلفة البضاعة = 350 جنيهًا." /></span>
                <span className="text-lg font-black text-foreground num">
                  <Money value={report.estimatedCost} />
                </span>
              </div>
              <div>
                <span className="flex items-center gap-1 text-muted-foreground"><span>عدد الفواتير ومتوسطها</span><MetricInfo title="عدد الفواتير ومتوسطها" summary="يعرض عدد فواتير البيع ومتوسط قيمة الفاتورة في الفترة." formula="متوسط الفاتورة = إجمالي مبالغ فواتير البيع ÷ عدد فواتير البيع." details={["المتوسط هنا يستخدم إجمالي مبالغ الفواتير قبل طرح المرتجعات.", "المرتجع لا ينشئ فاتورة بيع إضافية."]} example="إجمالي فواتير 2,000 جنيه على 10 فواتير = متوسط 200 جنيه للفاتورة." /></span>
                <span className="text-lg font-black text-foreground num">
                  {formatNumber(report.invoiceCount)} فاتورة ·{" "}
                  <Money value={report.averageOrderValue} />
                </span>
              </div>
            </div>
          </Card>

          {/* Full-Screen Comprehensive Ledger Card */}
          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-foreground">السجل المالي الكامل والشامل</h2>
                <p className="text-xs text-muted-foreground">
                  عرض تفصيلي لكل السجلات والحركات اليومية والفواتير في الشاشة كاملة
                </p>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="absolute end-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none" />
                <Input
                  value={ledgerSearch}
                  onChange={(e) => setLedgerSearch(e.target.value)}
                  placeholder="ابحث برقم الفاتورة أو الكاشير…"
                  className="pe-9 h-9 text-xs"
                />
              </div>
            </div>

            <Tabs defaultValue="daily">
              <TabsList>
                <TabsTrigger value="daily" className="text-xs font-bold">
                  السجل اليومي ({report.dailySeries.length} يوم)
                </TabsTrigger>
                <TabsTrigger value="invoices" className="text-xs font-bold">
                  سجل الفواتير ({filteredLedgerInvoices.length})
                </TabsTrigger>
                <TabsTrigger value="products" className="text-xs font-bold">
                  سجل مبيعات الأصناف ({report.topProducts.length})
                </TabsTrigger>
              </TabsList>

              <TabsContent value="daily" className="mt-4">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>التاريخ</TableHead>
                      <TableHead>اليوم</TableHead>
                      <TableHead>عدد الفواتير</TableHead>
                      <TableHead>إجمالي المبيعات</TableHead>
                      <TableHead>الربح التقديري</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {[...report.dailySeries].reverse().map((d) => (
                      <TableRow key={d.date}>
                        <TableCell className="font-mono text-xs">{d.date}</TableCell>
                        <TableCell className="font-semibold">{d.label}</TableCell>
                        <TableCell className="num font-bold">{formatNumber(d.count)}</TableCell>
                        <TableCell className="num font-black text-primary">
                          <Money value={d.sales} />
                        </TableCell>
                        <TableCell className="num font-bold text-success">
                          <Money value={d.profit} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TabsContent>

              <TabsContent value="invoices" className="mt-4">
                {filteredLedgerInvoices.length === 0 ? (
                  <EmptyState icon={Receipt} title="لا توجد فواتير مطابقة" />
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>رقم الفاتورة</TableHead>
                        <TableHead>التاريخ والوقت</TableHead>
                        <TableHead>الكاشير</TableHead>
                        <TableHead>وسيلة الدفع</TableHead>
                        <TableHead>الإجمالي</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredLedgerInvoices.map((inv) => (
                        <TableRow key={inv.id}>
                          <TableCell className="font-mono font-bold">#{inv.invoice_no}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {formatDateTime(inv.created_at)}
                          </TableCell>
                          <TableCell className="font-medium">{inv.cashier_name}</TableCell>
                          <TableCell>
                            <Badge variant="outline">
                              {PAYMENT_LABELS[inv.payment_method] ?? inv.payment_method}
                            </Badge>
                          </TableCell>
                          <TableCell className="font-black text-primary num">
                            <Money value={inv.total} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </TabsContent>

              <TabsContent value="products" className="mt-4">
                {report.topProducts.length === 0 ? (
                  <EmptyState icon={ShoppingBag} title="لا توجد بيانات أصناف" />
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>المنتج</TableHead>
                        <TableHead>الكمية المباعة</TableHead>
                        <TableHead>الإيراد</TableHead>
                        <TableHead>التكلفة</TableHead>
                        <TableHead>صافي الربح</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {report.topProducts.map((item) => {
                        const iconMeta = resolveProductIcon(item.name, item.productId);
                        return (
                          <TableRow key={item.productId}>
                            <TableCell className="font-semibold">
                              <div className="flex items-center gap-2.5">
                                <div
                                  className={cn(
                                    "flex size-8 items-center justify-center rounded-lg border shrink-0",
                                    iconMeta.bgClass,
                                  )}
                                >
                                  {iconMeta.render("size-5")}
                                </div>
                                <span>{item.name}</span>
                              </div>
                            </TableCell>
                            <TableCell className="num font-bold">
                              {formatNumber(item.quantity)}
                            </TableCell>
                            <TableCell className="num font-bold text-primary">
                              <Money value={item.revenue} />
                            </TableCell>
                            <TableCell className="num text-muted-foreground">
                              <Money value={item.cost} />
                            </TableCell>
                            <TableCell className="num font-black text-success">
                              <Money value={item.profit} />
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </TabsContent>
            </Tabs>
          </Card>
        </div>
      ) : (
        /* ══════════════ VISUAL CHARTS VIEW ══════════════ */
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {/* 1. Net Sales */}
            <Card className="p-5 border-border/80 bg-gradient-to-br from-surface to-primary-soft/15 shadow-xs hover:shadow-md transition-shadow">
              <div className="flex items-start justify-between">
                <div>
                  <span className="flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                    <span>صافي المبيعات</span>
                    <MetricInfo title="صافي المبيعات" summary="قيمة المبيعات بعد خصم المبالغ التي تم ردها للعملاء خلال الفترة المحددة." formula="إجمالي مبالغ فواتير البيع − قيمة المرتجعات المسجلة في الفترة." details={["خصومات الفاتورة محسوبة بالفعل في قيمة الفاتورة.", "المرتجعات تُحتسب بتاريخ تنفيذها."]} example="5,000 مبيعات − 400 مرتجعات = 4,600 جنيه." />
                  </span>
                  <div className="text-2xl font-black text-primary num mt-1.5">
                    <Money value={report.netSales} className="text-2xl font-black text-primary" />
                  </div>
                </div>
                <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <TrendingUp className="size-5" />
                </div>
              </div>
              <div className="mt-3 pt-2.5 border-t border-border/50 flex items-center justify-between text-[11px] text-muted-foreground">
                <span>{formatNumber(report.invoiceCount)} فاتورة بيع</span>
                <span className="inline-flex items-center gap-1">
                  متوسط:{" "}
                  <Money
                    value={report.averageOrderValue}
                    className="text-[11px] font-bold text-foreground"
                  />
                </span>
              </div>
            </Card>

            {/* 2. Estimated Net Profit */}
            <Card className="p-5 border-border/80 bg-gradient-to-br from-surface to-success-soft/20 shadow-xs hover:shadow-md transition-shadow">
              <div className="flex items-start justify-between">
                <div>
                  <span className="flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                    <span>صافي الأرباح التقديرية</span>
                    <MetricInfo title="صافي الربح التقديري" summary="تقدير لما يتبقى بعد تكلفة البضاعة والمرتجعات والمصروفات والهالك." formula="صافي المبيعات − تكلفة البضاعة + تكلفة المرتجعات السليمة المستردة − المصروفات − الهالك + عمولات المحفظة والمكنة." details={["المرتجع التالف لا يسترد تكلفة البضاعة.", "تُضاف العمولة فقط، وليس قيمة خدمة المكنة كاملة.", "تُحسب تكلفة المبيعات من لقطة تكلفة الوحدة المحفوظة وقت البيع. البنود التاريخية التي لا تحتوي لقطة تكلفة لا تُقدّر من السعر الحالي، وتظهر في التنبيه أعلى التقرير."]} example="4,600 − 3,000 + 200 − 300 − 50 + 25 = 1,475 جنيه." note="قيمة تقديرية تعتمد على دقة بيانات التكلفة والمصروفات." />
                  </span>
                  <div className="text-2xl font-black text-success num mt-1.5">
                    <Money value={report.netProfit} className="text-2xl font-black text-success" />
                  </div>
                </div>
                <div className="flex size-10 items-center justify-center rounded-xl bg-success/10 text-success">
                  <DollarSign className="size-5" />
                </div>
              </div>
              <div className="mt-3 pt-2.5 border-t border-border/50 flex items-center justify-between text-[11px] text-muted-foreground">
                <span>هامش الربح الإجمالي</span>
                <Badge variant="success" className="text-[10px] font-bold num">
                  {report.profitMargin}%
                </Badge>
              </div>
            </Card>

            {/* 3. COGS, Discounts & Returns */}
            <Card className="p-5 border-border/80 shadow-xs hover:shadow-md transition-shadow">
              <div className="flex items-start justify-between">
                <div>
                  <span className="flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                    <span>تكلفة البضاعة المباعة</span>
                    <MetricInfo title="تكلفة البضاعة المباعة" summary="تكلفة شراء المنتجات التي تم بيعها في الفترة." formula="مجموع كمية كل صنف مباع × تكلفة وحدته." details={["المرتجعات النقدية تظهر بشكل منفصل أسفل المؤشر.", "استرداد تكلفة المرتجع السليم يدخل في حساب صافي الربح وليس في تكلفة البيع الأصلية."]} example="2 وحدات × 100 جنيه + 3 وحدات × 50 جنيهًا = 350 جنيهًا." />
                  </span>
                  <div className="text-2xl font-black text-foreground num mt-1.5">
                    <Money
                      value={report.estimatedCost}
                      className="text-2xl font-black text-foreground"
                    />
                  </div>
                </div>
                <div className="flex size-10 items-center justify-center rounded-xl bg-warning/10 text-warning">
                  <TrendingDown className="size-5" />
                </div>
              </div>
              <div className="mt-3 pt-2.5 border-t border-border/50 flex items-center justify-between text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  خصومات:{" "}
                  <Money
                    value={report.discounts}
                    className="text-[11px] font-bold text-foreground"
                  />
                </span>
                <span className="inline-flex items-center gap-1">
                  مرتجعات:{" "}
                  <Money
                    value={report.refunds}
                    className="text-[11px] font-bold text-destructive"
                  />
                </span>
              </div>
            </Card>

            {/* 4. Top Payment Channel */}
            <Card className="p-5 border-border/80 shadow-xs hover:shadow-md transition-shadow">
              <div className="flex items-start justify-between">
                <div>
                  <span className="flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                    <span>أعلى وسيلة دفع</span>
                    <MetricInfo title="أعلى وسيلة دفع" summary="وسيلة الدفع التي حققت أكبر قيمة تحصيل صافية خلال الفترة." formula="مبلغ كل وسيلة = إجمالي فواتيرها − المرتجعات المرتبطة بها. ثم يختار النظام الوسيلة صاحبة أكبر مبلغ." details={["النسبة المعروضة هي مبلغ الوسيلة ÷ صافي المبيعات × 100.", "المؤشر يقارن قيمة الأموال وليس عدد العمليات."]} example="الكاش 3,000 جنيه والمحفظة 2,000 جنيه؛ أعلى وسيلة دفع هي الكاش." />
                  </span>
                  <p className="text-xl font-black text-foreground mt-1.5">
                    {topPaymentMethod ? topPaymentMethod.label : "لا توجد مبيعات"}
                  </p>
                </div>
                <div className="flex size-10 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-500">
                  <Banknote className="size-5" />
                </div>
              </div>
              <div className="mt-3 pt-2.5 border-t border-border/50 flex items-center justify-between text-[11px] text-muted-foreground">
                {topPaymentMethod ? (
                  <>
                    <Money
                      value={topPaymentMethod.amount}
                      className="text-[11px] font-bold text-foreground"
                    />
                    <span className="font-bold text-primary num">
                      {topPaymentMethod.percent}% من المبيعات
                    </span>
                  </>
                ) : (
                  <span>لم تسجل عمليات بعد</span>
                )}
              </div>
            </Card>
          </div>

          {(report.productDiscounts > 0 || report.discounts > 0) && (
            <Card className="p-4 border-violet-500/30 bg-violet-500/5">
              <div className="flex flex-wrap items-center justify-between gap-4 text-xs">
                <div>
                  <h3 className="font-extrabold text-violet-700 dark:text-violet-300">
                    أثر خصومات المنتجات والعروض على الأرباح
                  </h3>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    تُخصم عروض المنتجات من السعر الأساسي ولا تُحتسب كربح، مع بقاء تكلفة البضاعة كما هي
                    بدقة.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <div>
                    <span className="text-muted-foreground block text-[10px]">
                      المبيعات قبل الخصم
                    </span>
                    <Money value={report.grossSales} className="text-sm font-bold" />
                  </div>
                  <div>
                    <span className="text-violet-700 dark:text-violet-300 block text-[10px] font-bold">
                      خصومات عروض المنتجات
                    </span>
                    <Money
                      value={-report.productDiscounts}
                      tone="negative"
                      className="text-sm font-black"
                    />
                  </div>
                  {report.discounts > 0 && (
                    <div>
                      <span className="text-muted-foreground block text-[10px]">
                        خصومات الفواتير
                      </span>
                      <Money
                        value={-report.discounts}
                        tone="negative"
                        className="text-sm font-bold"
                      />
                    </div>
                  )}
                  <div>
                    <span className="text-muted-foreground block text-[10px]">تكلفة البضاعة</span>
                    <Money value={report.estimatedCost} className="text-sm font-bold" />
                  </div>
                  <div>
                    <span className="text-emerald-700 dark:text-emerald-300 block text-[10px] font-bold">
                      صافي الربح الفعلي
                    </span>
                    <Money
                      value={report.netProfit}
                      tone={report.netProfit >= 0 ? "positive" : "negative"}
                      className="text-sm font-black"
                    />
                  </div>
                </div>
              </div>
            </Card>
          )}

          {/* ── Charts Section ── */}
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            {/* Sales & Profit Area Chart */}
            <Card className="p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-sm font-bold text-foreground">
                    تطور المبيعات والأرباح اليومي
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    مقارنة صافي المبيعات بالأرباح المقدرة خلال الفترة
                  </p>
                </div>
                <div className="flex items-center gap-3 text-xs">
                  <span className="flex items-center gap-1.5 font-semibold">
                    <span className="size-2.5 rounded-full bg-primary" /> المبيعات
                  </span>
                  <span className="flex items-center gap-1.5 font-semibold">
                    <span className="size-2.5 rounded-full bg-success" /> الأرباح
                  </span>
                </div>
              </div>

              <div className="h-[290px] w-full" dir="ltr">
                {report.dailySeries.every((d) => d.sales === 0 && d.profit === 0) ? (
                  <div
                    className="flex h-full flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-surface-subtle/30 text-center text-xs text-muted-foreground"
                    dir="rtl"
                  >
                    <p className="font-bold text-foreground">لا توجد مبيعات مسجلة في هذه الفترة</p>
                    <p className="mt-1">سيظهر المنحنى التفاعلي تلقائياً بعد تسجيل أول عملية بيع.</p>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={report.dailySeries}
                      margin={{ top: 14, right: 16, left: 4, bottom: 4 }}
                    >
                      <defs>
                        <linearGradient id="rep-sales-grad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.38} />
                          <stop offset="95%" stopColor="#3B82F6" stopOpacity={0.02} />
                        </linearGradient>
                        <linearGradient id="rep-profit-grad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#10B981" stopOpacity={0.38} />
                          <stop offset="95%" stopColor="#10B981" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        strokeDasharray="4 4"
                        stroke="var(--border)"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="label"
                        minTickGap={24}
                        padding={{ left: 14, right: 14 }}
                        tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                        axisLine={false}
                        tickLine={false}
                        width={56}
                        tickFormatter={(v) => formatCompactNumber(Number(v)).text}
                      />
                      <Tooltip
                        content={({ active, payload, label }) => {
                          if (!active || !payload?.length) return null;
                          return (
                            <div
                              className="rounded-xl border border-border bg-surface/95 backdrop-blur-md p-3 shadow-lg text-xs space-y-1.5"
                              dir="rtl"
                            >
                              <p className="font-bold text-foreground border-b border-border pb-1">
                                {label}
                              </p>
                              {payload.map((entry) => (
                                <div
                                  key={entry.dataKey}
                                  className="flex items-center justify-between gap-4"
                                >
                                  <span className="text-muted-foreground">
                                    {entry.dataKey === "sales" ? "المبيعات:" : "الأرباح:"}
                                  </span>
                                  <span className="font-black num" style={{ color: entry.color }}>
                                    {formatMoney(Number(entry.value ?? 0))}
                                  </span>
                                </div>
                              ))}
                            </div>
                          );
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="sales"
                        stroke="#3B82F6"
                        strokeWidth={2.5}
                        fillOpacity={1}
                        fill="url(#rep-sales-grad)"
                        dot={{ r: 3.5, strokeWidth: 2, fill: "var(--surface)", stroke: "#3B82F6" }}
                        activeDot={{
                          r: 6,
                          strokeWidth: 2,
                          stroke: "var(--surface)",
                          fill: "#3B82F6",
                        }}
                        animationBegin={80}
                        animationDuration={750}
                        animationEasing="ease-out"
                      />
                      <Area
                        type="monotone"
                        dataKey="profit"
                        stroke="#10B981"
                        strokeWidth={2.5}
                        fillOpacity={1}
                        fill="url(#rep-profit-grad)"
                        dot={{ r: 3.5, strokeWidth: 2, fill: "var(--surface)", stroke: "#10B981" }}
                        activeDot={{
                          r: 6,
                          strokeWidth: 2,
                          stroke: "var(--surface)",
                          fill: "#10B981",
                        }}
                        animationBegin={180}
                        animationDuration={850}
                        animationEasing="ease-out"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </Card>

            {/* Payment Methods Donut Chart */}
            <Card className="p-5 flex flex-col">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-foreground">توزيع طرق الدفع</h2>
                  <p className="text-xs text-muted-foreground">
                    نسب التحصيل عبر وسائل الدفع المختلفة
                  </p>
                </div>
                {report.netSales > 0 && (
                  <Badge variant="secondary" className="text-[11px] font-bold num">
                    {report.paymentBreakdown.filter((p) => p.amount > 0).length} وسائل نشطة
                  </Badge>
                )}
              </div>

              {report.netSales === 0 ? (
                <div className="flex-1 flex items-center justify-center py-10 text-xs text-muted-foreground">
                  لا توجد مبيعات في هذه الفترة لعرض توزيع الدفع
                </div>
              ) : (
                <div className="flex-1 flex flex-col justify-between gap-3">
                  <div className="relative h-[205px] w-full" dir="ltr">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={report.paymentBreakdown.filter((p) => p.amount > 0)}
                          dataKey="amount"
                          nameKey="label"
                          cx="50%"
                          cy="50%"
                          innerRadius={56}
                          outerRadius={82}
                          paddingAngle={3}
                          minAngle={8}
                          cornerRadius={5}
                          animationDuration={550}
                        >
                          {report.paymentBreakdown
                            .filter((p) => p.amount > 0)
                            .map((entry) => (
                              <Cell
                                key={entry.method}
                                fill={PAYMENT_COLORS[entry.method] ?? "#64748B"}
                                stroke="var(--surface)"
                                strokeWidth={2}
                              />
                            ))}
                        </Pie>
                        <Tooltip
                          formatter={(value: number, name: string) => [formatMoney(value), name]}
                          contentStyle={{
                            borderRadius: "12px",
                            border: "1px solid var(--border)",
                            backgroundColor: "var(--surface)",
                            boxShadow: "var(--elev-md)",
                            fontSize: "12px",
                            direction: "rtl",
                            textAlign: "right",
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div
                      className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center"
                      dir="rtl"
                    >
                      <span className="text-[10px] font-medium text-muted-foreground">
                        صافي التحصيل
                      </span>
                      <Money
                        value={report.netSales}
                        className="text-xs font-black text-foreground"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5 pt-2.5 border-t border-border/50">
                    {report.paymentBreakdown.map((p) => (
                      <div
                        key={p.method}
                        className={cn(
                          "flex items-center justify-between text-xs gap-2 rounded-lg px-1.5 py-1 transition-colors",
                          p.amount > 0 ? "hover:bg-surface-subtle/60" : "opacity-50",
                        )}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="size-2.5 rounded-full shrink-0 ring-2 ring-surface"
                            style={{ backgroundColor: PAYMENT_COLORS[p.method] ?? "#64748B" }}
                          />
                          <span
                            className={cn(
                              "font-semibold truncate",
                              p.method === "instapay"
                                ? "text-purple-700 dark:text-purple-300 font-bold"
                                : "text-foreground",
                            )}
                          >
                            {p.label}
                          </span>
                          <span className="text-[10px] text-muted-foreground shrink-0 num">
                            ({p.count})
                          </span>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          {p.amount > 0 && (
                            <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-0.5">
                              ربح +
                              <Money
                                value={p.profit}
                                className="text-[10px] text-emerald-600 dark:text-emerald-400"
                              />
                            </span>
                          )}
                          <Money value={p.amount} className="font-bold text-foreground text-xs" />
                          <span className="text-[10px] font-bold text-muted-foreground w-10 text-end num">
                            {p.percent}%
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          </div>

          {/* ── Detailed Tables Tabs ── */}
          <Card className="p-5">
            <Tabs defaultValue="products">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4 border-b border-border pb-3">
                <TabsList>
                  <TabsTrigger value="products" className="text-xs font-bold gap-1.5">
                    <Award className="size-3.5" />
                    أفضل المنتجات مبيعاً
                  </TabsTrigger>
                  <TabsTrigger value="cashiers" className="text-xs font-bold gap-1.5">
                    <Users className="size-3.5" />
                    أداء الكاشيرين
                  </TabsTrigger>
                  <TabsTrigger value="recent" className="text-xs font-bold gap-1.5">
                    <Receipt className="size-3.5" />
                    أحدث الفواتير
                  </TabsTrigger>
                </TabsList>
              </div>

              {/* Tab 1: Top Products */}
              <TabsContent value="products" className="m-0 space-y-4">
                {report.topProducts.length === 0 ? (
                  <EmptyState
                    icon={ShoppingBag}
                    title="لا توجد مبيعات منتجات في هذه الفترة"
                    description="اختر فترة زمنية أخرى أو سجّل عمليات بيع جديدة لعرض تحليل الأصناف."
                  />
                ) : (
                  <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>المنتج</TableHead>
                          <TableHead>الكمية</TableHead>
                          <TableHead>الإيراد</TableHead>
                          <TableHead>صافي الربح</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {report.topProducts.map((item) => {
                          const iconMeta = resolveProductIcon(item.name, item.productId);
                          return (
                            <TableRow key={item.productId}>
                              <TableCell className="font-semibold">
                                <div className="flex items-center gap-2">
                                  <div
                                    className={cn(
                                      "flex size-7 items-center justify-center rounded-lg border shrink-0",
                                      iconMeta.bgClass,
                                    )}
                                  >
                                    {iconMeta.render("size-4.5")}
                                  </div>
                                  <span className="truncate max-w-[180px]">{item.name}</span>
                                </div>
                              </TableCell>
                              <TableCell className="num font-bold">
                                {formatNumber(item.quantity)}
                              </TableCell>
                              <TableCell className="num font-bold text-primary">
                                <Money value={item.revenue} />
                              </TableCell>
                              <TableCell className="num font-bold text-success">
                                <Money value={item.profit} />
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>

                    <div className="rounded-xl border border-border bg-surface-subtle/30 p-4 space-y-3.5">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-extrabold text-foreground">
                          الترتيب البصري لأعلى المنتجات مبيعاً
                        </h3>
                        <span className="text-[11px] text-muted-foreground">
                          حسب إجمالي الإيراد
                        </span>
                      </div>
                      <div className="space-y-3">
                        {(() => {
                          const topSlice = report.topProducts.slice(0, 6);
                          const maxRev = Math.max(...topSlice.map((i) => i.revenue), 1);
                          return topSlice.map((item, idx) => {
                            const iconMeta = resolveProductIcon(item.name, item.productId);
                            const pct = Math.max(6, Math.round((item.revenue / maxRev) * 100));
                            return (
                              <div key={item.productId} className="space-y-1.5">
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span className="num text-[10px] font-black text-muted-foreground w-4">
                                      #{idx + 1}
                                    </span>
                                    <div
                                      className={cn(
                                        "flex size-7 items-center justify-center rounded-lg border shrink-0",
                                        iconMeta.bgClass,
                                      )}
                                    >
                                      {iconMeta.render("size-4")}
                                    </div>
                                    <span className="font-bold text-foreground truncate">
                                      {item.name}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <span className="text-[10px] text-muted-foreground num">
                                      ({formatNumber(item.quantity)})
                                    </span>
                                    <span className="font-black text-primary num">
                                      <Money value={item.revenue} />
                                    </span>
                                  </div>
                                </div>
                                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                                  <div
                                    className={cn(
                                      "h-full rounded-full transition-all duration-500",
                                      idx === 0
                                        ? "bg-gradient-to-l from-primary to-blue-400"
                                        : idx === 1
                                          ? "bg-gradient-to-l from-emerald-500 to-teal-400"
                                          : "bg-primary/65",
                                    )}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                            );
                          });
                        })()}
                      </div>
                    </div>
                  </div>
                )}
              </TabsContent>

              {/* Tab 2: Cashier Performance */}
              <TabsContent value="cashiers" className="m-0">
                {report.cashierPerformance.length === 0 ? (
                  <EmptyState
                    icon={Users}
                    title="لا توجد بيانات موظفين لهذه الفترة"
                    description="ستظهر إحصائيات كل كاشير بمجرد تسجيل فواتير بيع."
                  />
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>اسم الكاشير / الموظف</TableHead>
                        <TableHead>عدد الفواتير</TableHead>
                        <TableHead>إجمالي المبيعات</TableHead>
                        <TableHead>متوسط الفاتورة</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {report.cashierPerformance.map((c) => (
                        <TableRow key={c.cashierId}>
                          <TableCell className="font-bold">{c.cashierName}</TableCell>
                          <TableCell className="num">{formatNumber(c.invoiceCount)}</TableCell>
                          <TableCell className="num font-black text-primary">
                            <Money value={c.totalSales} />
                          </TableCell>
                          <TableCell className="num text-muted-foreground">
                            <Money value={c.invoiceCount > 0 ? c.totalSales / c.invoiceCount : 0} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </TabsContent>

              {/* Tab 3: Recent Invoices */}
              <TabsContent value="recent" className="m-0">
                {report.recentInvoices.length === 0 ? (
                  <EmptyState
                    icon={Receipt}
                    title="لا توجد فواتير في هذه الفترة"
                    description="لم يتم تسجيل أي فواتير بيع ضمن النطاق الزمني المحدد."
                  />
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>رقم الفاتورة</TableHead>
                        <TableHead>التوقيت</TableHead>
                        <TableHead>الكاشير</TableHead>
                        <TableHead>طريقة الدفع</TableHead>
                        <TableHead>الإجمالي</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {report.recentInvoices.map((inv) => (
                        <TableRow key={inv.id}>
                          <TableCell className="font-mono font-bold">#{inv.invoice_no}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {formatDateTime(inv.created_at)}
                          </TableCell>
                          <TableCell>{inv.cashier_name}</TableCell>
                          <TableCell>
                            <Badge variant="outline" className="text-[11px]">
                              {PAYMENT_LABELS[inv.payment_method] ?? inv.payment_method}
                            </Badge>
                          </TableCell>
                          <TableCell className="font-black text-primary num">
                            <Money value={inv.total} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </TabsContent>
            </Tabs>
          </Card>
        </>
      )}

      <AccountantModeDialog open={accountantOpen} onOpenChange={setAccountantOpen} />

      <ConfirmDialog
        open={resetConfirmOpen}
        onOpenChange={setResetConfirmOpen}
        title="تصفير سجلات التقارير والمبيعات؟"
        description="سيتم الاحتفاظ بنسخة احتياطية كاملة من السجلات الحالية قبل التصفير، ويمكنك التراجع واستعادتها في أي وقت."
        confirmLabel="نعم، صفّر السجلات"
        tone="danger"
        onConfirm={handleResetReports}
      />
    </div>
  );
}
