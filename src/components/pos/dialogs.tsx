import { computeShiftTreasurySummary } from "@/lib/treasury";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  Banknote,
  Clock,
  CreditCard,
  HandCoins,
  Layers,
  PauseCircle,
  PlayCircle,
  Plus,
  Smartphone,
  Sparkles,
  Trash2,
  UserPlus,
  X,
  Zap,
} from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Field } from "@/components/app/field";
import { Money } from "@/components/app/money";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { errorMessage } from "@/lib/catalog";
import { formatMoney, formatNumber } from "@/lib/format";
import type { AppRole } from "@/lib/navigation";
import {
  canDiscountWithoutLimit,
  cartCount,
  discountAmount,
  expectedDrawerCash,
  isDiscountAllowed,
  maxCashierDiscount,
  PAYMENT_LABELS,
  PAYMENT_METHODS,
  PAYMENT_STYLES,
  paymentBreakdown,
  quickCashAmounts,
  resumeHeldCart,
  round2,
  type CartLine,
  type DiscountInput,
  type DiscountMode,
  type PaymentMethod,
  type SellableProduct,
} from "@/lib/pos";
import {
  addCustomer,
  closeShift,
  heldSalesQuery,
  holdSale,
  takeHeldSale,
  type Customer,
  type HeldSale,
  type Shift,
  type ShiftSale,
} from "@/lib/pos-data";
import { shiftCashMovesQuery } from "@/lib/sales-data";
import { cn } from "@/lib/utils";

const METHOD_ICONS: Record<PaymentMethod, typeof Banknote> = {
  cash: Banknote,
  card: CreditCard,
  wallet: Smartphone,
  instapay: Zap,
  transfer: ArrowLeftRight,
  credit: HandCoins,
};

/* ---------------------------------------------------------------- Discount */

export function DiscountDialog({
  open,
  onOpenChange,
  subtotal,
  current,
  roles,
  maxPercent,
  onApply,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  subtotal: number;
  current: DiscountInput | null;
  roles: AppRole[];
  maxPercent: number;
  onApply: (d: DiscountInput | null) => void;
}) {
  const [mode, setMode] = useState<DiscountMode>(current?.mode ?? "amount");
  const [value, setValue] = useState(current ? String(current.value) : "");
  const unlimited = canDiscountWithoutLimit(roles);
  const amount = discountAmount(subtotal, { mode, value: Number(value) || 0 });
  const raw = mode === "percent" ? (subtotal * (Number(value) || 0)) / 100 : Number(value) || 0;
  const allowed = raw <= subtotal && isDiscountAllowed(roles, subtotal, round2(raw), maxPercent);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!allowed) return;
    onApply(amount > 0 ? { mode, value: Number(value) } : null);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>خصم على الفاتورة</DialogTitle>
          <DialogDescription>
            {unlimited
              ? "يمكنك تطبيق أي خصم حتى قيمة الفاتورة."
              : `الحد المسموح للكاشير ${formatNumber(maxPercent, Number.isInteger(maxPercent) ? 0 : 2)}% (${formatMoney(maxCashierDiscount(subtotal, maxPercent))}). الخصم الأكبر يطبقه المشرف أو المدير.`}
          </DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={submit}>
          <Tabs value={mode} onValueChange={(v) => setMode(v as DiscountMode)}>
            <TabsList className="w-full">
              <TabsTrigger value="amount" className="flex-1">
                مبلغ
              </TabsTrigger>
              <TabsTrigger value="percent" className="flex-1">
                نسبة %
              </TabsTrigger>
            </TabsList>
          </Tabs>
          <Field label={mode === "percent" ? "نسبة الخصم %" : "قيمة الخصم"}>
            <Input
              type="number"
              min="0"
              step="0.01"
              inputSize="lg"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              autoFocus
              aria-invalid={!allowed}
            />
          </Field>
          <div className="flex items-center justify-between rounded-lg bg-surface-subtle p-3 text-sm">
            <span>الخصم</span>
            <Money value={amount} />
          </div>
          {!allowed && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {raw > subtotal ? "الخصم أكبر من قيمة الفاتورة" : "الخصم يتجاوز الحد المسموح للكاشير"}
            </p>
          )}
          <DialogFooter>
            {current && (
              <Button
                type="button"
                variant="destructive-soft"
                onClick={() => {
                  onApply(null);
                  onOpenChange(false);
                }}
              >
                إزالة الخصم
              </Button>
            )}
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              إلغاء
            </Button>
            <Button type="submit" disabled={!allowed}>
              تطبيق
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------------------------------------------------------- Checkout */

export function CheckoutDialog({
  open,
  onOpenChange,
  total,
  customers,
  pending,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  total: number;
  customers: Customer[];
  pending: boolean;
  onConfirm: (p: { method: PaymentMethod; paid: number; customer: Customer | null }) => void;
}) {
  const qc = useQueryClient();
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [cash, setCash] = useState("");
  const [customerId, setCustomerId] = useState<string>("");
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");

  const cashGiven = cash === "" ? total : Number(cash) || 0;
  const pay = paymentBreakdown(method, total, cashGiven);
  const customer = customers.find((c) => c.id === customerId) ?? null;
  const needsCustomer = method === "credit" && !customer;
  const quick = useMemo(() => quickCashAmounts(total), [total]);

  const add = useMutation({
    mutationFn: () => {
      if (!newName.trim()) throw new Error("اسم العميل مطلوب");
      return addCustomer(newName, newPhone);
    },
    onSuccess: (c) => {
      qc.setQueryData<Customer[]>(["customers"], (old) => [...(old ?? []), c]);
      setCustomerId(c.id);
      setAdding(false);
      setNewName("");
      setNewPhone("");
      toast.success("تمت إضافة العميل");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!pay.enough || needsCustomer || pending) return;
    onConfirm({ method, paid: pay.paid, customer });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>الدفع</DialogTitle>
          <DialogDescription>اختر طريقة الدفع ثم أكّد البيع.</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={submit}>
          <div className="flex items-center justify-between rounded-xl bg-primary-soft p-4">
            <span className="font-semibold">الإجمالي</span>
            <Money value={total} className="text-money-lg text-primary" />
          </div>

          <div
            role="radiogroup"
            aria-label="طريقة الدفع"
            className="grid grid-cols-2 sm:grid-cols-3 gap-2"
          >
            {PAYMENT_METHODS.map((m) => {
              const Icon = METHOD_ICONS[m];
              const active = m === method;
              const style = PAYMENT_STYLES[m];
              return (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setMethod(m)}
                  className={cn(
                    "relative flex min-h-touch items-center gap-2 rounded-xl border px-2.5 text-xs font-bold transition-all",
                    active ? style.activeCardClass : style.cardClass,
                  )}
                >
                  <span
                    className={cn(
                      "flex size-6 shrink-0 items-center justify-center rounded-lg",
                      style.iconBgClass,
                    )}
                  >
                    <Icon className="size-3.5" aria-hidden />
                  </span>
                  <span className="truncate">{PAYMENT_LABELS[m]}</span>
                  <span
                    className={cn(
                      "ms-auto rounded-full px-1.5 py-0.5 text-[8px] font-black tracking-wide",
                      style.badgeClass,
                    )}
                  >
                    {style.code}
                  </span>
                </button>
              );
            })}
          </div>

          {method === "cash" && (
            <div className="grid gap-3">
              <Field label="المبلغ المستلم">
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  inputSize="lg"
                  placeholder={formatMoney(total, { symbol: false })}
                  value={cash}
                  onChange={(e) => setCash(e.target.value)}
                  autoFocus
                />
              </Field>
              <div className="flex flex-wrap gap-2">
                {quick.map((v) => (
                  <Button
                    key={v}
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setCash(String(v))}
                  >
                    <span className="num">{formatMoney(v, { symbol: false })}</span>
                  </Button>
                ))}
              </div>
              <div className="flex items-center justify-between rounded-lg bg-surface-subtle p-3">
                <span className="font-semibold">الباقي للعميل</span>
                <Money
                  value={pay.change}
                  tone={pay.enough ? "positive" : "default"}
                  className="text-lg"
                />
              </div>
              {!pay.enough && (
                <p role="alert" className="text-sm font-medium text-destructive">
                  المبلغ المستلم أقل من الإجمالي
                </p>
              )}
            </div>
          )}

          {/* Customer Selection: Mandatory for credit, optional for other payment methods */}
          <div className="grid gap-3 pt-1 border-t border-border/50">
            {!adding ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-foreground">
                    العميل{" "}
                    {method === "credit" ? (
                      <span className="text-destructive font-bold">(إلزامي للبيع الآجل)</span>
                    ) : (
                      <span className="text-muted-foreground font-normal">(اختياري)</span>
                    )}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs text-primary"
                    onClick={() => setAdding(true)}
                  >
                    <UserPlus className="size-3.5" /> عميل جديد
                  </Button>
                </div>
                <Select value={customerId} onValueChange={setCustomerId}>
                  <SelectTrigger>
                    <SelectValue placeholder="اختر العميل (أو اتركه لعميل نقدي عام)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">بدون تحديد (عميل عام)</SelectItem>
                    {customers.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                        {c.phone ? ` — ${c.phone}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div className="grid gap-3 rounded-xl border border-border p-3 sm:grid-cols-2">
                <Field label="اسم العميل">
                  <Input value={newName} onChange={(e) => setNewName(e.target.value)} autoFocus />
                </Field>
                <Field label="رقم الهاتف">
                  <Input
                    dir="ltr"
                    inputMode="tel"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                  />
                </Field>
                <div className="flex gap-2 sm:col-span-2">
                  <Button
                    type="button"
                    size="sm"
                    loading={add.isPending}
                    onClick={() => add.mutate()}
                  >
                    حفظ العميل
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(false)}>
                    إلغاء
                  </Button>
                </div>
              </div>
            )}
            {method === "credit" && (
              <p className="text-xs text-warning font-medium">
                يُسجّل المبلغ كاملاً كمديونية مستحقة على العميل.
              </p>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              رجوع
            </Button>
            <Button
              type="submit"
              size="lg"
              variant="success"
              loading={pending}
              disabled={!pay.enough || needsCustomer || adding}
            >
              تأكيد البيع
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------------------------------------------------------- Close shift */

export function CloseShiftDialog({
  open,
  onOpenChange,
  shift,
  sales,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  shift: Shift;
  sales: ShiftSale[];
}) {
  const qc = useQueryClient();
  const [counted, setCounted] = useState("");
  const [countedWallet, setCountedWallet] = useState("");
  const [countedMachine, setCountedMachine] = useState("");
  const [notes, setNotes] = useState("");
  const byMethod = PAYMENT_METHODS.map((m) => ({
    m,
    total: round2(sales.filter((s) => s.payment_method === m).reduce((a, s) => a + s.total, 0)),
  }));
  const cashSales = byMethod.find((b) => b.m === "cash")?.total ?? 0;
  const { data: moves } = useQuery(shiftCashMovesQuery(shift.id));
  const { data: heldSales = [] } = useQuery(heldSalesQuery);
  const cashRefunds = moves?.cashRefunds ?? 0;
  const cashCollections = moves?.cashCollections ?? 0;
  const treasuryOps = computeShiftTreasurySummary(shift.id);
  const expected = round2(
    expectedDrawerCash(shift.opening_cash, cashSales, cashRefunds, cashCollections) +
      treasuryOps.opsCashDelta,
  );
  const walletSales = byMethod
    .filter((b) => b.m === "wallet" || b.m === "instapay" || b.m === "transfer")
    .reduce((a, b) => a + b.total, 0);
  const closingWallet = round2(
    (Number(shift.opening_wallet) || 0) + walletSales + treasuryOps.walletDelta,
  );
  const closingMachine = round2((Number(shift.opening_machine) || 0) + treasuryOps.machineDelta);
  const canReconcileWallet = shift.opening_wallet !== undefined;
  const canReconcileMachine = shift.opening_machine !== undefined;
  const walletDiff =
    countedWallet === "" ? null : round2((Number(countedWallet) || 0) - closingWallet);
  const machineDiff =
    countedMachine === "" ? null : round2((Number(countedMachine) || 0) - closingMachine);
  const diff = counted === "" ? null : round2((Number(counted) || 0) - expected);
  const reconciliationComplete =
    (!canReconcileWallet || countedWallet !== "") &&
    (!canReconcileMachine || countedMachine !== "");
  const hasPendingHeld = heldSales.length > 0;

  const close = useMutation({
    mutationFn: () =>
      closeShift(
        Number(counted) || 0,
        notes,
        canReconcileWallet ? Number(countedWallet) : undefined,
        canReconcileMachine ? Number(countedMachine) : undefined,
      ),
    onSuccess: (r) => {
      const differences = [
        { name: "الكاش", value: r.difference },
        ...(r.wallet_difference !== undefined
          ? [{ name: "المحفظة", value: r.wallet_difference }]
          : []),
        ...(r.machine_difference !== undefined
          ? [{ name: "المكنة", value: r.machine_difference }]
          : []),
      ];
      const mismatches = differences.filter((entry) => entry.value !== 0);
      toast.success(
        mismatches.length === 0
          ? "تم إغلاق الوردية — جميع الأرصدة مطابقة"
          : `تم إغلاق الوردية — ${mismatches
              .map((entry) => `${entry.name}: ${entry.value > 0 ? "زيادة" : "عجز"} ${formatMoney(Math.abs(entry.value))}`)
              .join(" · ")}`,
      );
      void qc.invalidateQueries({ queryKey: ["pos-shift"] });
      onOpenChange(false);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>إغلاق الوردية</DialogTitle>
          <DialogDescription>
            أدخل الرصيد الفعلي في الدرج، وطابق المحفظة والماكينة مع الرصيد المتوقع عند توفر بيانات الوردية المحلية.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (hasPendingHeld) {
              toast.error("يجب اتخاذ إجراء للفواتير المعلقة قبل إغلاق الوردية");
              return;
            }
            if (counted === "") {
              toast.error("أدخل النقدية الفعلية الموجودة في الدرج.");
              return;
            }
            if (!reconciliationComplete) {
              toast.error("أدخل الأرصدة الفعلية للمحفظة والماكينة قبل إغلاق الوردية.");
              return;
            }
            close.mutate();
          }}
        >
          {hasPendingHeld && (
            <div
              role="alert"
              className="rounded-xl border border-destructive/40 bg-destructive-soft p-3 text-xs font-bold text-destructive"
            >
              لا يمكن إغلاق الوردية حالياً لوجود {heldSales.length} فاتورة معلقة/مؤقتة. يرجى
              استئنافها أو حذفها أولاً من قائمة الفواتير المعلقة.
            </div>
          )}
          <dl className="grid gap-2 rounded-xl bg-surface-subtle p-3 text-sm">
            <div className="flex justify-between">
              <dt>رصيد البداية</dt>
              <dd>
                <Money value={shift.opening_cash} />
              </dd>
            </div>
            {canReconcileWallet && (
              <div className="flex justify-between text-xs text-primary font-bold border-t border-border/50 pt-1.5">
                <dt>الرصيد المتوقع في المحفظة الإلكترونية</dt>
                <dd>
                  <Money value={closingWallet} />
                </dd>
              </div>
            )}
            {canReconcileMachine && (
              <div className="flex justify-between text-xs text-amber-700 dark:text-amber-300 font-bold">
                <dt>الرصيد المتوقع في المكنة</dt>
                <dd>
                  <Money value={closingMachine} />
                </dd>
              </div>
            )}
            {treasuryOps.totalFeeProfit > 0 && (
              <div className="flex justify-between text-xs text-emerald-700 dark:text-emerald-300 font-bold">
                <dt>صافي أرباح العمولات (محفظة + مكنة)</dt>
                <dd>
                  +<Money value={treasuryOps.totalFeeProfit} />
                </dd>
              </div>
            )}
            {byMethod.map((b) => (
              <div key={b.m} className="flex justify-between">
                <dt>مبيعات {PAYMENT_LABELS[b.m]}</dt>
                <dd>
                  <Money value={b.total} />
                </dd>
              </div>
            ))}
            {cashRefunds > 0 && (
              <div className="flex justify-between">
                <dt>مرتجعات نقدية</dt>
                <dd>
                  <Money value={-cashRefunds} tone="negative" />
                </dd>
              </div>
            )}
            {cashCollections > 0 && (
              <div className="flex justify-between">
                <dt>تحصيل من العملاء نقداً</dt>
                <dd>
                  <Money value={cashCollections} />
                </dd>
              </div>
            )}
            <div className="flex justify-between border-t border-border pt-2 font-bold">
              <dt>النقدية المتوقعة</dt>
              <dd>
                <Money value={expected} />
              </dd>
            </div>
          </dl>
          <Field label="النقدية الفعلية في الدرج">
            <Input
              type="number"
              min="0"
              step="0.01"
              inputSize="lg"
              value={counted}
              onChange={(e) => setCounted(e.target.value)}
              autoFocus
            />
          </Field>
          {diff !== null && (
            <div className="flex items-center justify-between rounded-lg border border-border p-3 text-sm">
              <span>{diff === 0 ? "مطابق" : diff > 0 ? "زيادة" : "عجز"}</span>
              <Money value={diff} tone="auto" />
            </div>
          )}
          {canReconcileWallet && (
            <>
              <Field label="الرصيد الفعلي في المحفظة الإلكترونية">
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={countedWallet}
                  onChange={(e) => setCountedWallet(e.target.value)}
                  placeholder={formatMoney(closingWallet)}
                />
              </Field>
              {walletDiff !== null && (
                <div className="flex items-center justify-between rounded-lg border border-border p-3 text-sm">
                  <span>فرق المحفظة: {walletDiff === 0 ? "مطابق" : walletDiff > 0 ? "زيادة" : "عجز"}</span>
                  <Money value={walletDiff} tone="auto" />
                </div>
              )}
            </>
          )}
          {canReconcileMachine && (
            <>
              <Field label="الرصيد الفعلي في المكنة">
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={countedMachine}
                  onChange={(e) => setCountedMachine(e.target.value)}
                  placeholder={formatMoney(closingMachine)}
                />
              </Field>
              {machineDiff !== null && (
                <div className="flex items-center justify-between rounded-lg border border-border p-3 text-sm">
                  <span>فرق المكنة: {machineDiff === 0 ? "مطابق" : machineDiff > 0 ? "زيادة" : "عجز"}</span>
                  <Money value={machineDiff} tone="auto" />
                </div>
              )}
            </>
          )}
          <Field label="ملاحظات (اختياري)">
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              إلغاء
            </Button>
            <Button
              type="submit"
              variant="destructive"
              loading={close.isPending}
              disabled={counted === "" || !reconciliationComplete || hasPendingHeld}
            >
              إغلاق الوردية
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------------------------------------------------------- Hold Sale Dialog */

export function HoldSaleDialog({
  open,
  onOpenChange,
  lines,
  discount,
  shiftId,
  staffName,
  onHoldSuccess,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  lines: CartLine[];
  discount: DiscountInput | null;
  shiftId: string;
  staffName?: string;
  onHoldSuccess: () => void;
}) {
  const qc = useQueryClient();
  const [note, setNote] = useState("");
  const subtotal = lines.reduce((s, l) => s + l.price * l.quantity, 0);

  const hold = useMutation({
    mutationFn: () => holdSale({ lines, discount, note, shiftId, heldByName: staffName }),
    onSuccess: () => {
      toast.success("تم تعليق الفاتورة بنجاح — يمكنك استئنافها في أي وقت");
      void qc.invalidateQueries({ queryKey: ["held-sales"] });
      onHoldSuccess();
      onOpenChange(false);
      setNote("");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="flex size-9 items-center justify-center rounded-xl bg-warning/10 text-warning">
              <PauseCircle className="size-5" />
            </div>
            <div>
              <DialogTitle>تأجيل الفاتورة الحالية</DialogTitle>
              <DialogDescription>
                سيتم حفظ أصناف الفاتورة مؤقتاً لتتمكن من خدمة عميل آخر فوراً.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            hold.mutate();
          }}
          className="space-y-4"
        >
          <div className="rounded-xl border border-border bg-surface-subtle p-3 text-xs space-y-1">
            <div className="flex justify-between">
              <span className="text-muted-foreground">عدد الأصناف:</span>
              <span className="font-bold text-foreground num">
                {lines.length} صنف ({cartCount(lines)} قطعة)
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">إجمالي الفاتورة:</span>
              <span className="font-black text-primary num">{formatNumber(subtotal)} ج.م</span>
            </div>
          </div>

          <Field label="ملاحظة أو اسم العميل (اختياري)">
            <Input
              placeholder="مثال: العميل في السيارة / طاولة 4 / أبو يوسف…"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              autoFocus
            />
          </Field>

          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              إلغاء
            </Button>
            <Button type="submit" variant="default" loading={hold.isPending}>
              <PauseCircle className="size-4 me-1" />
              تأكيد التأجيل
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------------------------------------------------------- Held Sales Dialog */

export function HeldSalesDialog({
  open,
  onOpenChange,
  products,
  onSelectHeld,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  products: SellableProduct[];
  onSelectHeld: (lines: CartLine[], discount: DiscountInput | null) => void;
}) {
  const qc = useQueryClient();
  const { data: heldSales = [], isLoading } = useQuery(heldSalesQuery);

  const take = useMutation({
    mutationFn: (id: string) => takeHeldSale(id),
    onSuccess: (held) => {
      const { lines, changed } = resumeHeldCart(held.items, products, { allowBackorder: true });
      if (changed) {
        toast.info("تم تحديث أسعار أو كميات بعض الأصناف وفقاً للمخزون الحالي");
      }
      toast.success(`تم استئناف الفاتورة المعلقة #${held.hold_no}`);
      void qc.invalidateQueries({ queryKey: ["held-sales"] });
      onSelectHeld(lines, held.discount);
      onOpenChange(false);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: (id: string) => takeHeldSale(id),
    onSuccess: (held) => {
      toast.success(`تم حذف الفاتورة المعلقة #${held.hold_no}`);
      void qc.invalidateQueries({ queryKey: ["held-sales"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Layers className="size-5" />
            </div>
            <div>
              <DialogTitle>الفواتير المؤجلة والمعلقة ({heldSales.length})</DialogTitle>
              <DialogDescription>
                اختر فاتورة معلقة لاستئنافها ومتابعة عملية الدفع.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="scrollbar-thin max-h-[60vh] overflow-y-auto space-y-2 py-2">
          {isLoading ? (
            <p className="text-center text-xs text-muted-foreground py-8">جاري التحميل…</p>
          ) : heldSales.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center text-muted-foreground gap-2">
              <Clock className="size-8 text-muted-foreground/30" />
              <p className="text-sm font-semibold">لا توجد أي فواتير مؤجلة حالياً</p>
              <p className="text-xs text-muted-foreground/70">
                عند تعليق فاتورة أثناء البيع ستظهر هنا لاستئنافها بأي وقت
              </p>
            </div>
          ) : (
            heldSales.map((h) => (
              <div
                key={h.id}
                className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-3 shadow-2xs hover:border-primary/40 transition"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-md bg-warning/15 px-2 py-0.5 text-xs font-bold text-warning">
                        #{h.hold_no}
                      </span>
                      {h.note && (
                        <span className="text-xs font-bold text-foreground">{h.note}</span>
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      بواسطة: {h.held_by_name} ·{" "}
                      {new Date(h.created_at).toLocaleTimeString("ar-EG", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </p>
                  </div>

                  <div className="text-end">
                    <span className="text-sm font-black text-primary num block">
                      {formatNumber(h.subtotal)} ج.م
                    </span>
                    <span className="text-[10px] text-muted-foreground num">
                      {h.items.length} أصناف
                    </span>
                  </div>
                </div>

                {/* Items summary */}
                <div className="rounded-lg bg-surface-subtle px-2.5 py-1.5 text-[11px] text-muted-foreground line-clamp-1">
                  {h.items.map((it) => `${it.name} (${it.quantity})`).join(" · ")}
                </div>

                {/* Actions */}
                <div className="flex items-center justify-end gap-2 pt-1 border-t border-border/40">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive hover:bg-destructive/10 text-xs h-7 px-2"
                    loading={remove.isPending && remove.variables === h.id}
                    onClick={() => remove.mutate(h.id)}
                  >
                    <Trash2 className="size-3 me-1" />
                    إلغاء
                  </Button>
                  <Button
                    size="sm"
                    variant="default"
                    className="text-xs h-7 px-3 gap-1 font-bold"
                    loading={take.isPending && take.variables === h.id}
                    onClick={() => take.mutate(h.id)}
                  >
                    <PlayCircle className="size-3.5" />
                    استئناف الفاتورة
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>

        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            إغلاق
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------------------------------------------------------- Quick Item / Service Dialog */

export function QuickItemDialog({
  open,
  onOpenChange,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onAdd: (line: CartLine) => void;
}) {
  const [kind, setKind] = useState<"item" | "service">("item");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [qty, setQty] = useState("1");
  const [unit, setUnit] = useState("قطعة");

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const pVal = Number(price);
    const qVal = Number(qty);
    if (!name.trim()) {
      toast.error("يرجى كتابة اسم الصنف أو الخدمة");
      return;
    }
    if (isNaN(pVal) || pVal < 0) {
      toast.error("يرجى إدخال سعر صحيح");
      return;
    }
    if (isNaN(qVal) || qVal <= 0) {
      toast.error("يرجى إدخال كمية صحيحة أكبر من صفر");
      return;
    }

    const newLine: CartLine = {
      productId: (kind === "service" ? "service-" : "custom-") + Date.now(),
      name: name.trim(),
      price: round2(pVal),
      quantity: round2(qVal),
      unit: unit.trim() || (kind === "service" ? "خدمة" : "قطعة"),
      stock: 99999,
    };

    onAdd(newLine);
    toast.success(`تمت إضافة "${newLine.name}" إلى الفاتورة`);
    onOpenChange(false);
    setName("");
    setPrice("");
    setQty("1");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Sparkles className="size-5" />
            </div>
            <div>
              <DialogTitle>إضافة صنف سريع أو خدمة</DialogTitle>
              <DialogDescription>
                أضف منتجاً غير مسجل بالباركود أو خدمة إضافية (توصيل/صيانة) مباشرة للفاتورة.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Kind Selector */}
          <div className="flex rounded-xl border border-border bg-surface-subtle p-1">
            <button
              type="button"
              onClick={() => {
                setKind("item");
                setUnit("قطعة");
              }}
              className={cn(
                "flex-1 py-1.5 text-xs font-bold rounded-lg transition-all",
                kind === "item"
                  ? "bg-surface text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              صنف / منتج مؤقت
            </button>
            <button
              type="button"
              onClick={() => {
                setKind("service");
                setUnit("خدمة");
              }}
              className={cn(
                "flex-1 py-1.5 text-xs font-bold rounded-lg transition-all",
                kind === "service"
                  ? "bg-surface text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              خدمة سريعة (توصيل/أخرى)
            </button>
          </div>

          <Field label={kind === "service" ? "اسم الخدمة" : "اسم المنتج / الصنف"} required>
            <Input
              placeholder={
                kind === "service"
                  ? "مثال: خدمة توصيل للمنزل / تغليف هدايا…"
                  : "مثال: صنف يدوي / مكسرات مشكلة…"
              }
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
              required
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="السعر (ج.م)" required>
              <Input
                type="number"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                required
              />
            </Field>

            <Field label="الكمية" required>
              <Input
                type="number"
                min="0.01"
                step="any"
                placeholder="1"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                required
              />
            </Field>
          </div>

          <Field label="الوحدة (اختياري)">
            <Input
              placeholder={kind === "service" ? "خدمة" : "قطعة"}
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
            />
          </Field>

          {/* Quick presets for common services */}
          {kind === "service" && (
            <div className="space-y-1">
              <span className="text-[11px] font-semibold text-muted-foreground">
                خدمات شائعة سريعة:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { n: "خدمة توصيل", p: 20 },
                  { n: "خدمة توصيل سريع", p: 35 },
                  { n: "تغليف هدايا", p: 15 },
                  { n: "خدمة تركيب", p: 50 },
                ].map((s) => (
                  <button
                    key={s.n}
                    type="button"
                    onClick={() => {
                      setName(s.n);
                      setPrice(String(s.p));
                    }}
                    className="rounded-lg border border-border bg-surface-subtle px-2 py-1 text-[11px] font-medium text-foreground hover:bg-surface hover:border-primary/40 transition"
                  >
                    {s.n} ({s.p} ج.م)
                  </button>
                ))}
              </div>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              إلغاء
            </Button>
            <Button type="submit" variant="default">
              <Plus className="size-4 me-1" />
              إضافة للفاتورة
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
