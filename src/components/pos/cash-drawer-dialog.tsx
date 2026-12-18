import { computeShiftTreasurySummary } from "@/lib/treasury";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  CheckCircle2,
  Clock,
  Coins,
  DollarSign,
  HelpCircle,
  Layers,
  LockKeyhole,
  MinusCircle,
  Percent,
  PlusCircle,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import React, { useMemo, useState } from "react";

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
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDateTime, formatMoney, formatNumber } from "@/lib/format";
import {
  expectedDrawerCash,
  PAYMENT_LABELS,
  PAYMENT_STYLES,
  round2,
  type PaymentMethod,
} from "@/lib/pos";
import { openShiftQuery, shiftSalesQuery, type Shift, type ShiftSale } from "@/lib/pos-data";
import { shiftCashMovesQuery } from "@/lib/sales-data";
import { cn } from "@/lib/utils";

// Egyptian currency denominations for fast drawer counting
const CASH_DENOMINATIONS = [200, 100, 50, 20, 10, 5];

interface CashDrawerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shift: Shift;
  onCloseShiftRequest?: () => void;
}

export function CashDrawerDialog({
  open,
  onOpenChange,
  shift,
  onCloseShiftRequest,
}: CashDrawerDialogProps) {
  const [activeTab, setActiveTab] = useState<"summary" | "reconciliation" | "movements">("summary");
  const [countedCash, setCountedCash] = useState<string>("");
  const [denominationCounts, setDenominationCounts] = useState<Record<number, number>>({
    200: 0,
    100: 0,
    50: 0,
    20: 0,
    10: 0,
    5: 0,
  });
  const [useDenominations, setUseDenominations] = useState(false);

  // Fetch sales for this shift
  const { data: sales = [], isLoading: salesLoading } = useQuery(shiftSalesQuery(shift.id));
  const { data: cashMoves, isLoading: movesLoading } = useQuery(shiftCashMovesQuery(shift.id));

  // Calculations
  const cashSalesList = useMemo(() => sales.filter((s) => s.payment_method === "cash"), [sales]);
  const otherSalesList = useMemo(() => sales.filter((s) => s.payment_method !== "cash"), [sales]);

  const cashSalesTotal = useMemo(
    () => round2(cashSalesList.reduce((acc, s) => acc + s.total, 0)),
    [cashSalesList],
  );

  const cardSalesTotal = useMemo(
    () =>
      round2(sales.filter((s) => s.payment_method === "card").reduce((acc, s) => acc + s.total, 0)),
    [sales],
  );

  const walletSalesTotal = useMemo(
    () =>
      round2(
        sales.filter((s) => s.payment_method === "wallet").reduce((acc, s) => acc + s.total, 0),
      ),
    [sales],
  );

  const instapaySalesTotal = useMemo(
    () =>
      round2(
        sales.filter((s) => s.payment_method === "instapay").reduce((acc, s) => acc + s.total, 0),
      ),
    [sales],
  );

  const transferSalesTotal = useMemo(
    () =>
      round2(
        sales.filter((s) => s.payment_method === "transfer").reduce((acc, s) => acc + s.total, 0),
      ),
    [sales],
  );

  const creditSalesTotal = useMemo(
    () =>
      round2(
        sales.filter((s) => s.payment_method === "credit").reduce((acc, s) => acc + s.total, 0),
      ),
    [sales],
  );

  const [showChannelDetails, setShowChannelDetails] = useState(false);

  const cashRefunds = cashMoves?.cashRefunds ?? 0;
  const cashCollections = cashMoves?.cashCollections ?? 0;
  const onlyCashRefunds = cashMoves?.onlyCashRefunds ?? cashRefunds;
  const cashExpenses = cashMoves?.cashExpenses ?? 0;

  const treasuryOps = computeShiftTreasurySummary(shift.id);

  // Expected cash in drawer (including wallet/machine cash movements)
  const expectedCash = round2(
    expectedDrawerCash(shift.opening_cash, cashSalesTotal, cashRefunds, cashCollections) +
      treasuryOps.opsCashDelta,
  );

  // Total Inflows & Outflows
  const totalInflows = round2(
    shift.opening_cash +
      cashSalesTotal +
      cashCollections +
      (treasuryOps.opsCashDelta > 0 ? treasuryOps.opsCashDelta : 0),
  );
  const totalOutflows = round2(
    cashRefunds + (treasuryOps.opsCashDelta < 0 ? Math.abs(treasuryOps.opsCashDelta) : 0),
  );

  // Calculate sum from denominations if enabled
  const denominationSum = useMemo(() => {
    return Object.entries(denominationCounts).reduce((sum, [denom, count]) => {
      return sum + Number(denom) * (Number(count) || 0);
    }, 0);
  }, [denominationCounts]);

  const effectiveCounted = useDenominations
    ? denominationSum
    : countedCash === ""
      ? null
      : Number(countedCash) || 0;

  // Difference and percentage calculation
  const difference = effectiveCounted === null ? null : round2(effectiveCounted - expectedCash);
  const diffPercent =
    difference === null || expectedCash === 0 ? 0 : round2((difference / expectedCash) * 100);

  const handleDenomChange = (denom: number, count: number) => {
    setDenominationCounts((prev) => ({
      ...prev,
      [denom]: Math.max(0, count),
    }));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl sm:max-w-2xl max-h-[90dvh] overflow-hidden flex flex-col p-0">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-6 py-4 bg-surface-subtle/50">
          <div className="flex items-center gap-3">
            <div className="flex size-11 items-center justify-center rounded-2xl bg-primary/10 text-primary shadow-xs">
              <Banknote className="size-6" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold text-foreground">
                كشف حساب ورصيد درج الكاشير
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                متابعة حركة الصادرات والواردات النقدية ومطابقة رصيد الدرج الفعلي
              </DialogDescription>
            </div>
          </div>
        </div>

        {/* Tab Navigation */}
        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as typeof activeTab)}
          className="flex-1 flex flex-col min-h-0"
        >
          <div className="px-6 pt-3 pb-3 border-b border-border bg-surface">
            <TabsList className="grid w-full grid-cols-3 h-10 p-1 rounded-xl bg-muted/70">
              <TabsTrigger
                value="summary"
                className="text-xs font-bold gap-1.5 rounded-lg transition-all duration-150 data-[state=active]:bg-background data-[state=active]:shadow-sm"
              >
                <Coins className="size-4" />
                ملخص الدرج
              </TabsTrigger>
              <TabsTrigger
                value="reconciliation"
                className="text-xs font-bold gap-1.5 rounded-lg transition-all duration-150 data-[state=active]:bg-background data-[state=active]:shadow-sm"
              >
                <Percent className="size-4" />
                الجرد والمطابقة
              </TabsTrigger>
              <TabsTrigger
                value="movements"
                className="text-xs font-bold gap-1.5 rounded-lg transition-all duration-150 data-[state=active]:bg-background data-[state=active]:shadow-sm"
              >
                <Layers className="size-4" />
                الحركات ({sales.length})
              </TabsTrigger>
            </TabsList>
          </div>

          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            {/* ── Tab 1: Summary ── */}
            <TabsContent value="summary" className="m-0 space-y-4">
              <div className="grid grid-cols-3 gap-2 rounded-xl border border-border bg-muted/40 p-2.5 text-center">
                <div className="min-w-0">
                  <p className="text-[10px] text-muted-foreground font-semibold">نقدي بالدرج</p>
                  <p className="text-xs font-extrabold num text-foreground truncate">
                    {formatMoney(expectedCash)}
                  </p>
                </div>
                <div className="min-w-0 border-x border-border/60 px-1">
                  <p className="text-[10px] text-muted-foreground font-semibold">رصيد المحفظة</p>
                  <p className="text-xs font-extrabold num text-primary truncate">
                    {formatMoney(
                      round2(
                        (Number(shift.opening_wallet) || 0) +
                          sales
                            .filter((s) => s.payment_method === "wallet")
                            .reduce((a, s) => a + s.total, 0) +
                          treasuryOps.walletDelta,
                      ),
                    )}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] text-muted-foreground font-semibold">رصيد المكنة</p>
                  <p className="text-xs font-extrabold num text-foreground truncate">
                    {formatMoney(
                      round2((Number(shift.opening_machine) || 0) + treasuryOps.machineDelta),
                    )}
                  </p>
                </div>
              </div>
              {/* Highlight Expected Cash Card */}
              <div className="rounded-2xl border border-primary/25 bg-primary-soft/30 p-5 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="text-xs font-semibold text-muted-foreground block">
                      الرصيد الدفتري المتوقع حالياً في الدرج
                    </span>
                    <h2 className="text-3xl font-black text-primary num tracking-tight mt-1">
                      <Money value={expectedCash} className="text-3xl font-black text-primary" />
                    </h2>
                    <p className="text-[11px] text-muted-foreground mt-1">
                      عهدة البداية + المقبوضات النقدية − المرتجعات والمصروفات
                    </p>
                  </div>

                  <div className="flex flex-col items-end gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-lg bg-success/10 px-2.5 py-1 text-xs font-bold text-success border border-success/20">
                      <span className="size-2 rounded-full bg-success animate-pulse" />
                      الوردية مفتوحة
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      منذ {formatDateTime(shift.opened_at)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Inflows vs Outflows Cards Grid */}
              <div className="grid grid-cols-2 gap-3">
                {/* Inflows Box */}
                <div className="rounded-xl border border-success/30 bg-success-soft/20 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-success">
                    <ArrowDownLeft className="size-4" />
                    <span className="text-xs font-bold">إجمالي الواردات للدرج</span>
                  </div>
                  <p className="text-xl font-black text-success num">
                    <Money value={totalInflows} className="text-xl font-black text-success" />
                  </p>
                  <div className="space-y-1 pt-1 text-[11px] text-muted-foreground border-t border-success/20">
                    <div className="flex justify-between">
                      <span>عهدة البداية:</span>
                      <Money
                        value={shift.opening_cash}
                        className="font-semibold text-foreground text-[11px]"
                      />
                    </div>
                    <div className="flex justify-between">
                      <span>مبيعات نقدية ({cashSalesList.length} فاتورة):</span>
                      <Money
                        value={cashSalesTotal}
                        className="font-semibold text-foreground text-[11px]"
                      />
                    </div>
                    {cashCollections > 0 && (
                      <div className="flex justify-between">
                        <span>مقبوضات نقدية أخرى:</span>
                        <Money
                          value={cashCollections}
                          className="font-semibold text-foreground text-[11px]"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Outflows Box */}
                <div className="rounded-xl border border-destructive/30 bg-destructive-soft/20 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-destructive">
                    <ArrowUpRight className="size-4" />
                    <span className="text-xs font-bold">إجمالي المنصرفات من الدرج</span>
                  </div>
                  <p className="text-xl font-black text-destructive num">
                    <Money value={totalOutflows} className="text-xl font-black text-destructive" />
                  </p>
                  <div className="space-y-1 pt-1 text-[11px] text-muted-foreground border-t border-destructive/20">
                    <div className="flex justify-between">
                      <span>مرتجعات نقدية للعملاء:</span>
                      <Money
                        value={onlyCashRefunds}
                        className="font-semibold text-foreground text-[11px]"
                      />
                    </div>
                    <div className="flex justify-between">
                      <span>مصروفات نقدية أخرى:</span>
                      <Money
                        value={cashExpenses}
                        className="font-semibold text-foreground text-[11px]"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Non-Cash Breakdown — Collapsible Nested Panel */}
              <div className="rounded-xl border border-border bg-surface-subtle/50 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowChannelDetails((v) => !v)}
                  className="flex w-full items-center justify-between gap-2 p-4 text-start hover:bg-surface-subtle transition-colors"
                >
                  <div>
                    <span className="text-xs font-extrabold text-foreground block">
                      تفاصيل الحسابات الأخرى (خارج درج النقدية)
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      الحساب البنكي، فودافون كاش، إنستا باي، والتحويلات (منفصلة عن نقدي الدرج)
                    </span>
                  </div>
                  <Badge variant="secondary" className="text-[11px] font-bold shrink-0">
                    {showChannelDetails ? "إخفاء التفاصيل" : "عرض التفاصيل"}
                  </Badge>
                </button>

                {showChannelDetails && (
                  <div className="border-t border-border p-4 pt-3 grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs animate-in fade-in duration-150">
                    {[
                      { method: "card" as const, total: cardSalesTotal },
                      { method: "wallet" as const, total: walletSalesTotal },
                      { method: "instapay" as const, total: instapaySalesTotal },
                      { method: "transfer" as const, total: transferSalesTotal },
                      { method: "credit" as const, total: creditSalesTotal },
                    ].map((item) => {
                      const st = PAYMENT_STYLES[item.method];
                      return (
                        <div
                          key={item.method}
                          className={cn("rounded-lg border p-2.5", st.cardClass)}
                        >
                          <div className="flex items-center justify-between gap-1 mb-0.5">
                            <span className={cn("font-bold text-[10px]", st.textClass)}>
                              {PAYMENT_LABELS[item.method]}
                            </span>
                            <span
                              className={cn(
                                "rounded px-1 py-0 text-[8px] font-black",
                                st.badgeClass,
                              )}
                            >
                              {st.code}
                            </span>
                          </div>
                          <Money
                            value={item.total}
                            className={cn("font-extrabold text-sm", st.textClass)}
                          />
                        </div>
                      );
                    })}
                    <div className="rounded-lg border border-primary/25 bg-primary-soft/20 p-2.5">
                      <span className="text-primary font-bold block text-[10px] mb-0.5">
                        إجمالي غير النقدي
                      </span>
                      <Money
                        value={round2(
                          cardSalesTotal +
                            walletSalesTotal +
                            instapaySalesTotal +
                            transferSalesTotal,
                        )}
                        className="font-extrabold text-primary text-sm"
                      />
                    </div>
                  </div>
                )}
              </div>
            </TabsContent>

            {/* ── Tab 2: Reconciliation & Shortage / Surplus ── */}
            <TabsContent value="reconciliation" className="m-0 space-y-4">
              <div className="rounded-xl border border-border bg-surface p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-foreground">جرد ومطابقة نقدية الدرج</h3>
                    <p className="text-xs text-muted-foreground">
                      أدخل المبلغ الفعلي الموجود في الدرج لحساب نسبة العجز أو الزيادة
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setUseDenominations((v) => !v)}
                    className="text-xs gap-1.5"
                  >
                    <Coins className="size-3.5" />
                    <span>{useDenominations ? "إدخال إجمالي مباشر" : "عد الفئات النقدية"}</span>
                  </Button>
                </div>

                {/* Direct Total Input */}
                {!useDenominations ? (
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-foreground block">
                      المبلغ الفعلي الموجود بالدرج حالياً:
                    </label>
                    <div className="relative">
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="0.00"
                        value={countedCash}
                        onChange={(e) => setCountedCash(e.target.value)}
                        className="text-lg font-mono font-bold pe-12"
                        autoFocus
                      />
                      <span className="absolute end-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
                        جنيه
                      </span>
                    </div>
                  </div>
                ) : (
                  /* Egyptian Denominations Grid */
                  <div className="space-y-2 pt-1">
                    <label className="text-xs font-semibold text-foreground block">
                      عد الفئات النقدية بالدرج:
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {CASH_DENOMINATIONS.map((denom) => (
                        <div
                          key={denom}
                          className="flex items-center justify-between rounded-lg border border-border bg-surface-subtle p-2 text-xs"
                        >
                          <span className="font-bold text-foreground num">{denom} ج.م</span>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] text-muted-foreground">×</span>
                            <input
                              type="number"
                              min="0"
                              value={denominationCounts[denom] || ""}
                              onChange={(e) => handleDenomChange(denom, Number(e.target.value))}
                              placeholder="0"
                              className="w-14 h-7 rounded border border-border bg-surface text-center font-bold text-foreground text-xs focus:ring-1 focus:ring-primary focus:outline-none"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="flex justify-between items-center rounded-lg bg-surface-subtle p-2.5 text-xs font-bold">
                      <span>إجمالي الفئات المحسوبة:</span>
                      <span className="text-primary font-mono text-sm">
                        {formatNumber(denominationSum)} ج.م
                      </span>
                    </div>
                  </div>
                )}

                {/* Quick Match Button (Set to exact expected) */}
                <div className="flex items-center gap-2 pt-1">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setUseDenominations(false);
                      setCountedCash(String(expectedCash));
                    }}
                    className="text-xs gap-1"
                  >
                    <CheckCircle2 className="size-3 text-success" />
                    <span>مطابقة بالمبلغ المتوقع ({formatNumber(expectedCash)} ج.م)</span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setCountedCash("");
                      setDenominationCounts({ 200: 0, 100: 0, 50: 0, 20: 0, 10: 0, 5: 0 });
                    }}
                    className="text-xs text-muted-foreground"
                  >
                    تفريغ
                  </Button>
                </div>
              </div>

              {/* Reconciliation Result Card */}
              {effectiveCounted !== null && difference !== null && (
                <div
                  className={cn(
                    "rounded-2xl border p-4.5 space-y-3 transition-all",
                    difference === 0
                      ? "border-success/30 bg-success-soft/20 text-success"
                      : difference > 0
                        ? "border-primary/30 bg-primary-soft/20 text-primary"
                        : "border-destructive/30 bg-destructive-soft/20 text-destructive",
                  )}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      {difference === 0 ? (
                        <CheckCircle2 className="size-5 text-success" />
                      ) : difference > 0 ? (
                        <TrendingUp className="size-5 text-primary" />
                      ) : (
                        <TrendingDown className="size-5 text-destructive" />
                      )}
                      <div>
                        <span className="text-sm font-bold block leading-tight">
                          {difference === 0
                            ? "الصندوق مطابق تماماً"
                            : difference > 0
                              ? "يوجد زيادة نقدية في الدرج"
                              : "يوجد عجز نقدي في الدرج"}
                        </span>
                        <span className="text-[11px] opacity-80">
                          {difference === 0
                            ? "المبلغ الفعلي يساوي الرصيد الدفتري المتوقع بالضبط"
                            : difference > 0
                              ? "المبلغ الفعلي في الدرج أكبر من المبيعات المسجلة"
                              : "المبلغ الفعلي في الدرج أقل من المفترض وجوده"}
                        </span>
                      </div>
                    </div>

                    <div className="text-end">
                      <span className="text-xl font-black font-mono block num">
                        {difference > 0 ? `+${formatNumber(difference)}` : formatNumber(difference)}{" "}
                        ج.م
                      </span>
                      {expectedCash > 0 && difference !== 0 && (
                        <span className="text-xs font-bold opacity-90 block">
                          نسبة {difference > 0 ? "الزيادة" : "العجز"}: {Math.abs(diffPercent)}%
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Summary Comparison Grid */}
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-current/15 text-xs text-foreground">
                    <div className="rounded-lg bg-surface/80 p-2">
                      <span className="text-muted-foreground block text-[10px]">
                        المبلغ المتوقع دفترياً
                      </span>
                      <span className="font-bold font-mono num">
                        <Money value={expectedCash} />
                      </span>
                    </div>
                    <div className="rounded-lg bg-surface/80 p-2">
                      <span className="text-muted-foreground block text-[10px]">
                        المبلغ الفعلي بالدرج
                      </span>
                      <span className="font-bold font-mono num">
                        <Money value={effectiveCounted} />
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </TabsContent>

            {/* ── Tab 3: Detailed Ledger Movements ── */}
            <TabsContent value="movements" className="m-0 space-y-3">
              <div className="space-y-2">
                <span className="text-xs font-bold text-foreground block">
                  سجل فواتير وحركات الوردية الحالية:
                </span>
                {sales.length === 0 ? (
                  <p className="text-center py-8 text-muted-foreground text-xs">
                    لم يتم تسجيل أي فواتير بيع في هذه الوردية حتى الآن
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-72 overflow-y-auto scrollbar-thin">
                    {sales.map((s) => {
                      const isCash = s.payment_method === "cash";
                      return (
                        <div
                          key={s.id}
                          className="flex items-center justify-between rounded-xl border border-border bg-surface p-2.5 text-xs hover:border-primary/30 transition"
                        >
                          <div className="flex items-center gap-2.5">
                            <span
                              className={cn(
                                "flex size-7 items-center justify-center rounded-lg text-[10px] font-bold",
                                isCash
                                  ? "bg-success/10 text-success"
                                  : "bg-surface-subtle text-muted-foreground",
                              )}
                            >
                              {isCash
                                ? "كاش"
                                : s.payment_method === "card"
                                  ? "فيزا"
                                  : s.payment_method}
                            </span>
                            <div>
                              <span className="font-bold text-foreground">
                                فاتورة #{s.invoice_no}
                              </span>
                              <span className="text-[10px] text-muted-foreground block">
                                {formatDateTime(s.created_at)}
                              </span>
                            </div>
                          </div>

                          <div className="text-end">
                            <span className="font-black text-foreground num font-mono">
                              <Money value={s.total} />
                            </span>
                            <span className="text-[10px] text-muted-foreground block">
                              {PAYMENT_LABELS[s.payment_method]}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </TabsContent>
          </div>
        </Tabs>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-border px-6 py-3 bg-surface-subtle/50">
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)} className="text-xs">
            إغلاق النافذة
          </Button>

          {onCloseShiftRequest && (
            <Button
              variant="default"
              size="sm"
              onClick={() => {
                onOpenChange(false);
                onCloseShiftRequest();
              }}
              className="text-xs gap-1.5"
            >
              <LockKeyhole className="size-3.5" />
              <span>إغلاق وتسليم الوردية</span>
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Compact Pill Indicator for the Header / Status bar.
 */
export function CashDrawerIndicator({
  onOpenDrawerDetails,
  className,
}: {
  onOpenDrawerDetails?: () => void;
  className?: string;
}) {
  const { data: shift } = useQuery(openShiftQuery);
  const { data: sales = [] } = useQuery(
    shift ? shiftSalesQuery(shift.id) : { queryKey: ["none"], queryFn: () => [] },
  );
  const { data: cashMoves } = useQuery(
    shift
      ? shiftCashMovesQuery(shift.id)
      : {
          queryKey: ["none"],
          queryFn: () => ({
            cashRefunds: 0,
            cashCollections: 0,
            onlyCashRefunds: 0,
            cashExpenses: 0,
            onlyCashCollections: 0,
            cashDeposits: 0,
          }),
        },
  );

  if (!shift) return null;

  const cashSalesTotal = round2(
    sales.filter((s) => s.payment_method === "cash").reduce((acc, s) => acc + s.total, 0),
  );
  const cashRefunds = cashMoves?.cashRefunds ?? 0;
  const cashCollections = cashMoves?.cashCollections ?? 0;
  const onlyCashRefunds = cashMoves?.onlyCashRefunds ?? cashRefunds;
  const cashExpenses = cashMoves?.cashExpenses ?? 0;
  const treasuryOps = computeShiftTreasurySummary(shift.id);
  const expectedCash = round2(
    expectedDrawerCash(shift.opening_cash, cashSalesTotal, cashRefunds, cashCollections) +
      treasuryOps.opsCashDelta,
  );

  return (
    <button
      type="button"
      onClick={onOpenDrawerDetails}
      title="انقر لعرض تفاصيل الصادرات والواردات ومطابقة درج الكاشير"
      className={cn(
        "inline-flex items-center gap-2 h-8 rounded-lg border border-foreground/20 bg-card px-3 text-xs font-bold text-foreground shadow-sm transition-colors hover:bg-accent hover:border-foreground/30 active:scale-[0.99] cursor-pointer select-none",
        className,
      )}
    >
      <Banknote className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
      <span className="text-muted-foreground hidden sm:inline">الدرج</span>
      <Money value={expectedCash} className="font-bold text-foreground num" />
    </button>
  );
}
