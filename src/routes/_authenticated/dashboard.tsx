import { computeShiftTreasurySummary } from "@/lib/treasury";
import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpLeft,
  Banknote,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Clock,
  CreditCard,
  DollarSign,
  HandCoins,
  Package,
  Receipt,
  ShoppingCart,
  Smartphone,
  SwatchBook,
  TrendingUp,
  Users,
  Wallet,
  Zap,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Money } from "@/components/app/money";
import { PageHeader } from "@/components/app/page-header";
import { StatCard } from "@/components/app/stat-card";
import { MetricInfo } from "@/components/app/metric-info";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useCurrentStaff } from "@/hooks/use-current-staff";
import { productsQuery } from "@/lib/catalog";
import { isDesktopApp } from "@/lib/desktop-bridge";
import {
  formatCompactNumber,
  formatDate,
  formatDateTime,
  formatMoney,
  formatNumber,
} from "@/lib/format";
import { canAccessPath } from "@/lib/navigation";
import {
  expectedDrawerCash,
  PAYMENT_LABELS,
  PAYMENT_STYLES,
  round2,
  type PaymentMethod,
} from "@/lib/pos";
import { openShiftQuery, shiftSalesQuery, todaySalesQuery } from "@/lib/pos-data";
import { shiftCashMovesQuery } from "@/lib/sales-data";
import { resolveProductIcon } from "@/lib/product-icons";
import { financialReportQuery, getPeriodRange } from "@/lib/reports-data";
import { pageMeta } from "@/lib/seo";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: pageMeta("لوحة التحكم", "ملخص مبيعات اليوم والوصول السريع لشاشات المتجر."),
  }),
  component: DashboardPage,
});

const PHASES = [
  { n: 1, title: "نظام التصميم وهيكل التطبيق", done: true },
  { n: 2, title: "المنتجات والأصناف والمخزون", done: true },
  { n: 3, title: "نقطة البيع والإيصال والوردية", done: true },
  { n: 4, title: "الفواتير والمرتجعات والعملاء والموردون", done: true },
  { n: 5, title: "لوحة التحكم والتقارير", done: true },
  { n: 6, title: "الموظفون والصلاحيات والإعدادات", done: true },
];

const QUICK = [
  { to: "/pos", label: "بيع جديد", icon: ShoppingCart, hint: "F2" },
  { to: "/reports", label: "التقارير المالية", icon: BarChart3 },
  { to: "/products", label: "المنتجات", icon: Package },
  { to: "/invoices", label: "الفواتير", icon: Receipt },
] as const;

function DashboardPage() {
  const [reportsReady, setReportsReady] = useState(false);
  const [backupReminder, setBackupReminder] = useState<string | null>(null);

  useEffect(() => {
    if (!isDesktopApp() || !window.livDesktop) return;
    let active = true;
    void window.livDesktop
      .listBackups()
      .then((list) => {
        if (!active) return;
        const latest = list[0];
        if (!latest) {
          setBackupReminder("لم يتم إنشاء نسخة احتياطية على القرص بعد. يُنصح بأخذ نسخة احتياطية الآن.");
          return;
        }
        const ageDays = (Date.now() - new Date(latest.createdAt).getTime()) / (1000 * 60 * 60 * 24);
        if (ageDays >= 7) {
          setBackupReminder(
            `مرّ ${Math.floor(ageDays)} يوماً على آخر نسخة احتياطية. يُفضّل حفظ نسخة جديدة لحماية بيانات المتجر.`,
          );
        }
      })
      .catch(() => {
        // ignore backup check error
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const win = window as Window & {
      requestIdleCallback?: (fn: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === "function") {
      const id = win.requestIdleCallback(() => setReportsReady(true), { timeout: 250 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(() => setReportsReady(true), 120);
    return () => window.clearTimeout(timer);
  }, []);

  const { data: staff } = useCurrentStaff();
  const roles = staff?.roles ?? [];
  const canViewReports = canAccessPath(roles, "/reports");
  const canManageInventory = canAccessPath(roles, "/inventory");
  const visibleQuick = QUICK.filter((q) => canAccessPath(roles, q.to));
  const firstName = staff?.fullName.split(" ")[0];
  const { data: today, isLoading: todayLoading } = useQuery(todaySalesQuery);
  const { data: products = [], isLoading: productsLoading } = useQuery(productsQuery);
  const { data: weekReport } = useQuery({
    ...financialReportQuery(getPeriodRange("7d")),
    enabled: reportsReady && canViewReports,
  });
  const { data: todayReport } = useQuery({
    ...financialReportQuery(getPeriodRange("today")),
    enabled: reportsReady && canViewReports,
  });
  const { data: openShift } = useQuery(openShiftQuery);
  const { data: shiftSales = [] } = useQuery({
    ...shiftSalesQuery(openShift?.id ?? ""),
    enabled: Boolean(openShift?.id),
  });
  const { data: shiftMoves } = useQuery({
    ...shiftCashMovesQuery(openShift?.id ?? ""),
    enabled: Boolean(openShift?.id),
  });
  const [balanceExpanded, setBalanceExpanded] = useState(false);

  const drawerCashSales = round2(
    shiftSales.filter((s) => s.payment_method === "cash").reduce((acc, s) => acc + s.total, 0),
  );
  const currentDrawerBalance = openShift
    ? round2(
        expectedDrawerCash(
          openShift.opening_cash,
          drawerCashSales,
          shiftMoves?.cashRefunds ?? 0,
          shiftMoves?.cashCollections ?? 0,
        ) + computeShiftTreasurySummary(openShift.id).opsCashDelta,
      )
    : (todayReport?.paymentBreakdown.find((p) => p.method === "cash")?.amount ?? 0);

  const lowStockItems = products
    .filter((p) => p.is_active && p.stock <= p.min_stock)
    .sort((a, b) => a.stock - b.stock);

  return (
    <div className="page-container space-y-6">
      {backupReminder && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-xs text-foreground">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden />
            <span>{backupReminder}</span>
          </div>
          <Button variant="outline" size="sm" asChild>
            <Link to="/settings">فتح النسخ الاحتياطي</Link>
          </Button>
        </div>
      )}
      <PageHeader
        title={firstName ? `مرحبًا، ${firstName}` : "مرحبًا"}
        description={`ملخص اليوم — ${formatDate(new Date())}`}
        actions={
          <div className="flex items-center gap-2">
            {canViewReports && (
              <Button variant="secondary" size="lg" asChild>
                <Link to="/reports">
                  <BarChart3 />
                  التقارير المالية
                </Link>
              </Button>
            )}
          </div>
        }
      />

      {canViewReports && todayReport && !todayReport.costHistoryComplete && (
        <Card role="alert" className="border-warning/40 bg-warning/5 px-4 py-3">
          <p className="text-sm font-bold text-warning">صافي الربح غير مكتمل</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            توجد {todayReport.uncostedCostLines} بنود بيع/مرتجع بلا تكلفة محفوظة وقت العملية، و{todayReport.unitemizedSales} فواتير قديمة بلا تفاصيل أصناف كاملة. لن نعرض الربح كرقم نهائي؛ راجع تفاصيل التنبيه في التقارير.
          </p>
        </Card>
      )}

      {/* KPI Summary Cards — Balanced Hierarchy */}
      <div
        className={cn(
          "grid gap-4",
          canViewReports
            ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.72fr)]"
            : "lg:grid-cols-[minmax(0,1fr)_minmax(0,0.72fr)]",
        )}
      >
        <div>
          <StatCard
            label="مبيعات اليوم"
            value={<Money value={today?.total ?? 0} />}
            icon={TrendingUp}
            loading={todayLoading}
            hint={
              today?.count ? `${formatNumber(today.count)} فاتورة اليوم` : "تظهر بعد أول عملية بيع"
            }
            info={{
              summary: "مجموع إجماليات فواتير البيع التي سُجلت من بداية اليوم حتى الآن.",
              formula: "مبيعات اليوم = مجموع إجمالي الفواتير المسجلة اليوم.",
              details: [
                "يعتمد على قيمة الفاتورة بعد خصم خصم الفاتورة.",
                "لا يطرح المرتجعات من هذا المؤشر؛ لذلك قد يختلف عن صافي المبيعات في التقارير.",
                "تتحدد السجلات المعروضة بحسب صلاحيات المستخدم ومصدر البيانات.",
              ],
              example: "إذا سجل المحل 3 فواتير بقيم 100 و250 و150 جنيهًا، فمبيعات اليوم = 500 جنيه.",
            }}
          />
        </div>
        {canViewReports && (
          <div>
            <StatCard
              label="صافي ربح اليوم (تقديري)"
              value={todayReport?.costHistoryComplete === false ? "غير مكتمل" : <Money value={todayReport?.netProfit ?? 0} />}
              icon={DollarSign}
              tone="success"
              loading={todayLoading}
              hint={todayReport?.costHistoryComplete === false ? "تكلفة تاريخية ناقصة؛ راجع التقارير" : todayReport?.profitMargin ? `هامش ربح ${todayReport.profitMargin}%` : undefined}
              info={{
                summary: "تقدير لما تبقى من المبيعات بعد تكلفة البضاعة والمرتجعات والمصروفات والهالك، مع إضافة عمولات خدمات المحفظة والمكنة.",
                formula: "صافي المبيعات − تكلفة البضاعة + تكلفة المرتجعات السليمة المستردة − المصروفات − خسارة الهالك + عمولات الخدمات.",
                details: [
                  "المرتجع التالف لا يعيد تكلفة البضاعة إلى الربح.",
                  "تُحتسب العمولة فقط كربح؛ قيمة خدمة الشحن نفسها ليست ربحًا.",
                  "تُحفظ تكلفة الوحدة مع بند البيع. البنود القديمة التي لا تحتوي تكلفة تاريخية لا تُقدّر من تكلفة المنتج الحالية، ويظهر نقصها في تنبيه التقارير.",
                ],
                example: "مبيعات صافية 1,000 − تكلفة 650 + تكلفة مرتجع سليم 50 − مصروفات 100 = ربح تقديري 300 جنيه.",
                note: "هذا تقدير تشغيلي وليس قائمة دخل محاسبية معتمدة؛ تتأثر دقته بتسجيل التكاليف والمصروفات والهالك بصورة صحيحة.",
              }}
            />
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
          {canViewReports && (
            <Card className="flex items-center justify-between gap-3 px-4 py-3 border-border">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-info/15 text-info">
                  <Receipt className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-muted-foreground truncate">
                    فواتير آخر 7 أيام
                  </p>
                  <div className="flex items-center gap-1">
                    <p className="text-lg font-black text-foreground num leading-tight">
                      {weekReport ? formatNumber(weekReport.invoiceCount) : "—"}
                    </p>
                    <MetricInfo
                      title="فواتير آخر 7 أيام"
                      summary="عدد فواتير البيع المسجلة خلال اليوم الحالي والستة أيام السابقة."
                      formula="عدد الفواتير = عدد سجلات البيع الواقعة داخل الفترة المحددة."
                      details={["لا يمثل عدد العملاء؛ فقد يشتري العميل أكثر من مرة.", "لا تُحسب المرتجعات كفاتورة بيع جديدة."]}
                      example="إذا سُجلت 25 فاتورة خلال آخر سبعة أيام، فالمؤشر يعرض 25 فاتورة."
                    />
                  </div>
                </div>
              </div>
              <Link
                to="/invoices"
                className="text-[11px] font-bold text-primary hover:underline shrink-0"
              >
                الفواتير
              </Link>
            </Card>
          )}

          <Card className="flex items-center justify-between gap-3 px-4 py-3 border-border">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-destructive/15 text-destructive">
                <Package className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-muted-foreground truncate">
                  نواقص المخزون
                </p>
                <p className="text-lg font-black text-destructive num leading-tight">
                  {productsLoading ? "—" : formatNumber(lowStockItems.length)}
                </p>
              </div>
            </div>
            {canManageInventory && (
              <Link
                to="/inventory"
                className="text-[11px] font-bold text-primary hover:underline shrink-0"
              >
                المخزون
              </Link>
            )}
          </Card>
        </div>
      </div>

      {/* Drawer Cash + Nested Channel Balances & Profit Split */}
      <Card className="overflow-hidden border-primary/20">
        <div className="flex flex-wrap items-center justify-between gap-4 p-5 bg-gradient-to-l from-primary-soft/25 via-surface to-surface">
          <div className="flex items-center gap-3.5">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/15 text-primary shadow-xs">
              <Banknote className="size-6" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 text-xs font-bold text-muted-foreground">
                  <span>
                    {openShift
                      ? "الرصيد الفعلي في الدرج الآن (نقدي فقط)"
                      : "النقدي المسجل اليوم (الدرج)"}
                  </span>
                  <MetricInfo
                    title="رصيد الدرج النقدي"
                    summary="المبلغ النقدي المتوقع وجوده فعليًا في درج المحل، وليس رصيد المحفظة أو المكنة."
                    formula="رصيد الدرج = رصيد بداية الوردية + مبيعات الكاش + التحصيلات النقدية − المرتجعات والمصروفات والمدفوعات النقدية + أثر عمليات المحفظة والمكنة النقدي."
                    details={[
                      "المحفظة الإلكترونية ورصيد المكنة لا يدخلان ضمن هذا الرقم.",
                      "حركات تحويل المحفظة والمكنة تؤثر فقط بالجزء النقدي الذي دخل الدرج أو خرج منه.",
                      "عند عدم وجود وردية مفتوحة، يعرض المؤشر صافي مبيعات الكاش المسجل اليوم.",
                    ]}
                    note="هذا رصيد متوقع من الحركات المسجلة؛ المطابقة النهائية تتطلب عدّ النقد الفعلي عند إغلاق الوردية."
                  />
                </span>
                {openShift && (
                  <Badge variant="success" className="text-[10px] px-2 py-0">
                    وردية مفتوحة
                  </Badge>
                )}
              </div>
              <p className="text-2xl sm:text-3xl font-black text-primary num mt-0.5">
                <Money value={currentDrawerBalance} />
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                منفصل تماماً عن التحويلات البنكية، إنستا باي، وفودافون كاش
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div
              className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5 text-end"
            >
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                <span>إجمالي ربح اليوم (كل القنوات)</span>
                <MetricInfo
                  title="إجمالي ربح اليوم"
                  summary="صافي الربح التقديري من جميع قنوات الدفع خلال اليوم، وليس النقد الموجود في الدرج."
                  formula="صافي المبيعات − تكلفة البضاعة + تكلفة المرتجعات السليمة المستردة − المصروفات − خسائر الهالك + عمولات المحفظة والمكنة."
                  details={[
                    "قيمة خدمة الشحن أو التحويل ليست ربحًا؛ العمولة فقط تُضاف للربح.",
                    "المرتجع التالف لا يعيد تكلفة البضاعة إلى الربح.",
                    "تختلف دقة التكلفة بين الوضع المحلي ومسار Supabase عند عدم وجود تكلفة تاريخية محفوظة.",
                  ]}
                  note="رقم تقديري يعتمد على تسجيل تكلفة الشراء والمصروفات والهالك بصورة صحيحة."
                />
              </span>
              <span className="text-lg font-black text-emerald-700 dark:text-emerald-300 num">
                {todayReport?.costHistoryComplete === false ? "غير مكتمل" : <Money value={todayReport?.netProfit ?? 0} />}
              </span>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setBalanceExpanded((v) => !v)}
              className="gap-1.5 font-bold"
            >
              <Wallet className="size-4 text-primary" />
              <span>
                {balanceExpanded ? "إخفاء تقسيم القنوات والأرباح" : "تفاصيل الحسابات والأرباح"}
              </span>
              {balanceExpanded ? (
                <ChevronUp className="size-4" />
              ) : (
                <ChevronDown className="size-4" />
              )}
            </Button>
          </div>
        </div>

        {balanceExpanded && (
          <div className="border-t border-border bg-surface-subtle/30 p-5 space-y-3 animate-in fade-in duration-200">
            <div className="flex items-center justify-between text-xs">
              <span className="font-extrabold text-foreground">
                توزيع السيولة والأرباح حسب قناة الدفع (اليوم)
              </span>
              <span className="text-muted-foreground">كل قناة محسوبة بشكل مستقل</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {(todayReport?.paymentBreakdown ?? []).map((ch) => {
                const st = PAYMENT_STYLES[ch.method];
                const Icon =
                  ch.method === "cash"
                    ? Banknote
                    : ch.method === "card"
                      ? CreditCard
                      : ch.method === "wallet"
                        ? Smartphone
                        : ch.method === "instapay"
                          ? Zap
                          : ch.method === "transfer"
                            ? ArrowLeftRight
                            : HandCoins;

                return (
                  <div
                    key={ch.method}
                    className={cn("rounded-xl border p-3.5 transition-colors", st.cardClass)}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={cn(
                            "flex size-8 items-center justify-center rounded-lg",
                            st.iconBgClass,
                          )}
                        >
                          <Icon className="size-4" />
                        </span>
                        <div>
                          <span className="inline-flex items-center gap-1">
                            <span className={cn("text-xs font-extrabold", st.textClass)}>
                              {ch.label}
                            </span>
                            <MetricInfo
                              title={`حساب قناة ${ch.label}`}
                              summary="صافي قيمة المبيعات المحصلة من وسيلة الدفع هذه، والربح الإجمالي المقدر المرتبط بفواتيرها."
                              formula="الدخل = فواتير هذه الوسيلة − مرتجعاتها. الربح = صافي الدخل − تكلفة بضاعة فواتيرها + تكلفة المرتجعات السليمة المستردة."
                              details={[
                                "هذا ربح إجمالي حسب قناة الدفع قبل توزيع المصروفات العامة وخسائر الهالك وعمولات الخدمات المنفصلة.",
                                "عدد العمليات يعبر عن فواتير البيع، وليس عدد التحويلات البنكية أو حركات الخزينة.",
                              ]}
                              example="دخل صافٍ 1,000 جنيه − تكلفة 700 جنيه + تكلفة مرتجع سليم 50 جنيهًا = ربح قناة 350 جنيهًا."
                            />
                          </span>
                          <span className="text-[10px] text-muted-foreground num">
                            {ch.count} عملية
                          </span>
                        </div>
                      </div>
                      <Badge
                        className={cn("text-[9px] px-1.5 py-0 border-0 font-black", st.badgeClass)}
                      >
                        {st.code}
                      </Badge>
                    </div>
                    <div className="flex items-baseline justify-between border-t border-border/50 pt-2 text-xs">
                      <span className="text-muted-foreground">الدخل:</span>
                      <Money value={ch.amount} className="font-black text-sm text-foreground" />
                    </div>
                    <div className="flex items-baseline justify-between pt-1 text-[11px]">
                      <span className="text-muted-foreground">الربح المقدر:</span>
                      <span className="font-bold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-0.5">
                        +
                        <Money
                          value={ch.profit}
                          className="text-[11px] text-emerald-600 dark:text-emerald-400"
                        />
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Card>

      {/* 7-Day Sales & Profit Pulse + Low Stock Alerts */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        {/* 7-Day Sales Sparkline */}
        <Card className="p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-foreground">
                نبض المبيعات والأرباح (آخر 7 أيام)
              </h2>
              <p className="text-xs text-muted-foreground">
                اتجاه المبيعات اليومي مقارنة بصافي الربح
              </p>
            </div>
            {canViewReports && (
              <Button variant="ghost" size="sm" asChild className="text-xs text-primary gap-1">
                <Link to="/reports">
                  <span>التقرير الكامل</span>
                  <ArrowUpLeft className="size-3.5" />
                </Link>
              </Button>
            )}
          </div>

          <div className="h-[230px] w-full flex-1" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={weekReport?.dailySeries ?? []}
                margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="dash-sales-grad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#3B82F6" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="dash-profit-grad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10B981" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                  axisLine={false}
                  tickLine={false}
                  width={54}
                  tickFormatter={(v) => formatCompactNumber(Number(v)).text}
                />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (!active || !payload?.length) return null;
                    return (
                      <div
                        className="rounded-xl border border-border bg-surface/95 backdrop-blur-md p-2.5 shadow-lg text-xs space-y-1"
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
                  fill="url(#dash-sales-grad)"
                />
                <Area
                  type="monotone"
                  dataKey="profit"
                  stroke="#10B981"
                  strokeWidth={2}
                  fill="url(#dash-profit-grad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        {/* Critical Low Stock Alerts */}
        <Card className="flex flex-col">
          <CardHeader className="flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <AlertTriangle className="size-4 text-warning" />
                تنبيهات نواقص المخزون
              </CardTitle>
              <CardDescription>أصناف قاربت على النفاد أو نفدت</CardDescription>
            </div>
            {canManageInventory && (
              <Button variant="ghost" size="sm" asChild className="text-xs text-primary">
                <Link to="/inventory">المخزون</Link>
              </Button>
            )}
          </CardHeader>
          <CardContent className="flex-1">
            {lowStockItems.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-center text-muted-foreground text-xs">
                <CheckCircle2 className="size-8 text-success mb-2 opacity-80" />
                <p className="font-bold text-foreground">المخزون في حالة ممتازة</p>
                <p className="mt-0.5">لا توجد نواقص حرجة حالياً</p>
              </div>
            ) : (
              <div className="space-y-2">
                {lowStockItems.slice(0, 5).map((p) => {
                  const iconMeta = resolveProductIcon(p.name, p.id);
                  const isOut = p.stock <= 0;
                  return (
                    <div
                      key={p.id}
                      className="flex items-center justify-between rounded-xl border border-border bg-surface-subtle/40 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={cn(
                            "flex size-7 items-center justify-center rounded-lg border shrink-0",
                            iconMeta.bgClass,
                          )}
                        >
                          {iconMeta.render("size-4.5")}
                        </div>
                        <span className="font-bold text-foreground truncate">{p.name}</span>
                      </div>
                      <Badge
                        variant={isOut ? "danger" : "warning"}
                        className="shrink-0 text-[10px] num"
                      >
                        {isOut ? "نفد" : `متبقي ${formatNumber(p.stock)}`}
                      </Badge>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Bottom Row: Quick Access + Recent Transactions */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Quick Access */}
        <Card>
          <CardHeader>
            <CardTitle>وصول سريع</CardTitle>
            <CardDescription>أكثر الشاشات استخدامًا</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3">
            {visibleQuick.map((q) => (
              <Link
                key={q.to}
                to={q.to}
                className="group flex min-h-24 flex-col justify-between rounded-xl border border-border bg-surface p-4 transition-colors hover:border-primary/40 hover:bg-primary-soft"
              >
                <span className="flex items-center justify-between">
                  <q.icon className="size-6 text-primary" aria-hidden />
                  {"hint" in q && (
                    <kbd className="rounded border border-border px-1.5 font-sans text-[0.6875rem] font-semibold text-muted-foreground">
                      {q.hint}
                    </kbd>
                  )}
                </span>
                <span className="text-sm font-bold">{q.label}</span>
              </Link>
            ))}
          </CardContent>
        </Card>

        {/* Recent Activity */}
        <Card>
          <CardHeader className="flex-row items-center justify-between pb-3">
            <div>
              <CardTitle>أحدث الفواتير</CardTitle>
              <CardDescription>آخر عمليات البيع المسجلة</CardDescription>
            </div>
            <Button variant="ghost" size="sm" asChild className="text-xs text-primary">
              <Link to="/invoices">الكل</Link>
            </Button>
          </CardHeader>
          <CardContent>
            {!weekReport?.recentInvoices.length ? (
              <div className="flex flex-col items-center justify-center py-8 text-center text-xs text-muted-foreground">
                <Clock className="size-7 opacity-40 mb-2" />
                <p>لا توجد فواتير مسجلة خلال الأسبوع</p>
              </div>
            ) : (
              <div className="space-y-2">
                {weekReport.recentInvoices.slice(0, 5).map((inv) => (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between rounded-xl border border-border/70 bg-surface-subtle/30 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-mono font-bold text-foreground block">
                        فاتورة #{inv.invoice_no}
                      </span>
                      <span className="text-[10px] text-muted-foreground">
                        {formatDateTime(inv.created_at)}
                      </span>
                    </div>
                    <div className="text-end">
                      <span className="font-black text-primary num block">
                        <Money value={inv.total} />
                      </span>
                      <span className="text-[10px] text-muted-foreground">
                        {PAYMENT_LABELS[inv.payment_method] ?? inv.payment_method}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
