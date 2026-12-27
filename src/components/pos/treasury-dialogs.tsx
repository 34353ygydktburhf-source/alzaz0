import { ArrowDownLeft, ArrowUpRight, History, Landmark, Smartphone, Wallet, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Field } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatMoney as formatCurrency } from "@/lib/format";
import { round2 } from "@/lib/pos";
import {
  addTreasuryEventDurable,
  calcTierFee,
  getMachineTiers,
  getTreasuryEvents,
  getWalletTiers,
  MACHINE_SERVICES,
  TREASURY_ACCOUNT_LABEL,
  validateTreasuryEvent,
  voidTreasuryEventDurable,
  type TreasuryAccount,
  type TreasuryEvent,
} from "@/lib/treasury";

interface CommonProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shiftId: string;
  currentCash: number;
  currentWallet: number;
  currentMachine: number;
  cashierName?: string;
  onSaved: () => void;
}

export function WalletTransferDialog({
  open,
  onOpenChange,
  shiftId,
  currentCash,
  currentWallet,
  currentMachine,
  cashierName,
  onSaved,
}: CommonProps) {
  const [mode, setMode] = useState<"withdraw" | "deposit">("withdraw");
  const [amountStr, setAmountStr] = useState("");
  const [feeStr, setFeeStr] = useState("");
  const [feeTouched, setFeeTouched] = useState(false);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setAmountStr("");
      setFeeStr("");
      setFeeTouched(false);
      setNote("");
    }
  }, [open]);

  const amount = Math.max(0, Number(amountStr) || 0);
  const autoFee = calcTierFee(amount, getWalletTiers());
  const fee = feeTouched ? Math.max(0, Number(feeStr) || 0) : autoFee;

  useEffect(() => {
    if (!feeTouched) {
      setFeeStr(amount > 0 ? String(autoFee) : "");
    }
  }, [amount, autoFee, feeTouched]);

  const nextCash = mode === "withdraw" ? round2(currentCash - amount) : round2(currentCash + amount + fee);
  const nextWallet = mode === "withdraw" ? round2(currentWallet + amount + fee) : round2(currentWallet - amount);
  const insufficientCash = mode === "withdraw" && amount > 0 && nextCash < 0;
  const insufficientWallet = mode === "deposit" && amount > 0 && nextWallet < 0;
  const walletBlocked = insufficientCash || insufficientWallet;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (amount <= 0) {
      toast.error("أدخل مبلغاً صحيحاً أكبر من صفر");
      return;
    }
    if (insufficientCash) {
      toast.error(
        `لا يمكن تنفيذ السحب: الكاش المتاح في الدرج (${formatCurrency(currentCash)}) أقل من المطلوب (${formatCurrency(amount)})`,
      );
      return;
    }
    if (insufficientWallet) {
      toast.error(
        `لا يمكن تنفيذ التحويل: رصيد المحفظة الحالي (${formatCurrency(currentWallet)}) أقل من المطلوب (${formatCurrency(amount)})`,
      );
      return;
    }
    const eventDraft = {
      kind: mode === "withdraw" ? ("wallet_withdraw" as const) : ("wallet_deposit" as const),
      source: "wallet" as const,
      amount,
      fee,
    };
    const validationError = validateTreasuryEvent(eventDraft, {
      cash: currentCash,
      wallet: currentWallet,
      machine: currentMachine,
    });
    if (validationError) {
      toast.error(validationError);
      return;
    }
    if (saving) return;
    setSaving(true);
    try {
      const event = await addTreasuryEventDurable({
        shiftId,
        ...eventDraft,
        cashierName: cashierName ?? "الكاشير",
        note:
          note.trim() ||
          (mode === "withdraw" ? "سحب نقدي من المحفظة" : "تحويل / إيداع إلى محفظة عميل"),
      });
      toast.success(
        `${mode === "withdraw" ? "تم تسجيل سحب" : "تم تسجيل تحويل"} ${formatCurrency(amount)} (عمولة ${formatCurrency(fee)}) · إيصال ${event.receiptNo}`,
      );
      onSaved();
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر حفظ حركة المحفظة.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto overflow-x-hidden p-5">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Wallet className="size-4.5 text-emerald-600 dark:text-emerald-400" />
            تحويل محفظة (خدمة سريعة)
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3.5 min-w-0">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode("withdraw")}
              className={`flex flex-col items-center gap-0.5 rounded-xl border px-3 py-2 text-center transition ${
                mode === "withdraw"
                  ? "border-primary bg-primary/10 text-primary font-bold"
                  : "border-border bg-surface text-muted-foreground hover:bg-surface-subtle"
              }`}
            >
              <span className="flex items-center gap-1 text-xs font-bold">
                <ArrowDownLeft className="size-3.5" />
                سحب نقدي
              </span>
              <span className="text-[10px]">العميل يحوّلك ← تديه كاش</span>
            </button>
            <button
              type="button"
              onClick={() => setMode("deposit")}
              className={`flex flex-col items-center gap-0.5 rounded-xl border px-3 py-2 text-center transition ${
                mode === "deposit"
                  ? "border-primary bg-primary/10 text-primary font-bold"
                  : "border-border bg-surface text-muted-foreground hover:bg-surface-subtle"
              }`}
            >
              <span className="flex items-center gap-1 text-xs font-bold">
                <ArrowUpRight className="size-3.5" />
                تحويل / إيداع
              </span>
              <span className="text-[10px]">تحوّل للعميل ← يديك كاش</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="المبلغ (ج.م)">
              <Input
                type="number"
                step="any"
                min="0"
                autoFocus
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder="0"
              />
            </Field>
            <Field label="العمولة (تلقائية)">
              <Input
                type="number"
                step="any"
                min="0"
                value={feeStr}
                onChange={(e) => {
                  setFeeTouched(true);
                  setFeeStr(e.target.value);
                }}
                placeholder={String(autoFee)}
              />
            </Field>
          </div>

          <Field label="رقم الهاتف أو ملاحظة (اختياري)">
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="مثال: 010xxxxxxx فودافون كاش"
            />
          </Field>

          {/* Fixed-height compact 3-column preview — prevents layout jump or overflow */}
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-border bg-surface-subtle/60 p-2.5 text-center text-[11px]">
            <div className="min-w-0">
              <p className="text-[10px] text-muted-foreground truncate">الدرج بعد العملية</p>
              <p
                className={`font-black num truncate ${
                  amount > 0
                    ? mode === "withdraw"
                      ? "text-destructive"
                      : "text-emerald-600 dark:text-emerald-400"
                    : "text-foreground"
                }`}
              >
                {formatCurrency(nextCash)}
              </p>
            </div>
            <div className="min-w-0 border-x border-border/60 px-1">
              <p className="text-[10px] text-muted-foreground truncate">المحفظة بعد العملية</p>
              <p
                className={`font-black num truncate ${
                  amount > 0
                    ? mode === "withdraw"
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-destructive"
                    : "text-foreground"
                }`}
              >
                {formatCurrency(nextWallet)}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-[10px] text-muted-foreground truncate">ربح العمولة</p>
              <p className="font-black text-primary num truncate">+{formatCurrency(fee)}</p>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              إلغاء
            </Button>
            <Button type="submit" disabled={amount <= 0 || saving} loading={saving}>
              تنفيذ العملية
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function MachineTransactionDialog({
  open,
  onOpenChange,
  shiftId,
  currentCash,
  currentWallet,
  currentMachine,
  onSaved,
}: CommonProps) {
  const [serviceId, setServiceId] = useState(MACHINE_SERVICES[0]?.id ?? "airtime");
  const [saving, setSaving] = useState(false);
  const [amountStr, setAmountStr] = useState("");
  const [feeStr, setFeeStr] = useState("");
  const [feeTouched, setFeeTouched] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    if (open) {
      setAmountStr("");
      setFeeStr("");
      setFeeTouched(false);
      setNote("");
    }
  }, [open]);

  const amount = Math.max(0, Number(amountStr) || 0);
  const autoFee = calcTierFee(amount, getMachineTiers());
  const fee = feeTouched ? Math.max(0, Number(feeStr) || 0) : autoFee;

  useEffect(() => {
    if (!feeTouched) {
      setFeeStr(amount > 0 ? String(autoFee) : "");
    }
  }, [amount, autoFee, feeTouched]);

  const serviceObj = MACHINE_SERVICES.find((s) => s.id === serviceId) ?? {
    id: "airtime",
    label: "شحن رصيد",
    shortDesc: "",
  };
  const nextMachine = round2(currentMachine - amount);
  const nextCash = round2(currentCash + amount + fee);
  const totalFromCustomer = round2(amount + fee);
  const insufficientMachine = amount > 0 && nextMachine < 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (amount <= 0) {
      toast.error("أدخل قيمة المعاملة");
      return;
    }
    if (insufficientMachine) {
      toast.error(
        `لا يمكن تنفيذ العملية: رصيد المكنة المتاح (${formatCurrency(currentMachine)}) أقل من المطلوب (${formatCurrency(amount)})`,
      );
      return;
    }
    const eventDraft = {
      kind: "machine_tx" as const,
      source: "machine" as const,
      amount,
      fee,
    };
    const validationError = validateTreasuryEvent(eventDraft, {
      cash: currentCash,
      wallet: currentWallet,
      machine: currentMachine,
    });
    if (validationError) {
      toast.error(validationError);
      return;
    }
    if (saving) return;
    setSaving(true);
    try {
      const event = await addTreasuryEventDurable({
        shiftId,
        ...eventDraft,
        cashierName: cashierName ?? "الكاشير",
        serviceType: serviceObj.id,
        note: note.trim() || serviceObj.label,
      });
      toast.success(
        `تم تسجيل حركة ${serviceObj.label}: المطلوب من العميل ${formatCurrency(totalFromCustomer)} (ربح ${formatCurrency(fee)}) · إيصال ${event.receiptNo}. تأكد من تنفيذ الخدمة لدى مزود الماكينة.`,
      );
      onSaved();
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر حفظ حركة الماكينة.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl max-h-[90dvh] overflow-y-auto overflow-x-hidden p-5">
        <DialogHeader>
          <DialogTitle className="flex items-center justify-between gap-2 pe-7 text-base">
            <span className="flex items-center gap-2">
              <Smartphone className="size-4.5 text-violet-600 dark:text-violet-400" />
              معاملات المكنة
            </span>
            <span className="rounded-lg bg-secondary border border-border px-2.5 py-1 text-xs font-bold text-foreground num">
              رصيد المكنة: {formatCurrency(currentMachine)}
            </span>
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3.5 min-w-0">
          {/* Compact 4-col service pills — no tall descriptions, fits cleanly without scrolling */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {MACHINE_SERVICES.map((srv) => (
              <button
                key={srv.id}
                type="button"
                title={srv.shortDesc}
                onClick={() => setServiceId(srv.id)}
                className={`rounded-xl border px-2 py-2 text-center text-[11px] font-bold leading-tight transition truncate ${
                  serviceId === srv.id
                    ? "border-primary bg-primary text-primary-foreground shadow-2xs"
                    : "border-border bg-surface hover:bg-surface-subtle text-foreground"
                }`}
              >
                {srv.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="قيمة المعاملة (من المكنة)">
              <Input
                type="number"
                step="any"
                min="0"
                autoFocus
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder="0"
              />
            </Field>
            <Field label="العمولة / الضريبة (تلقائية)">
              <Input
                type="number"
                step="any"
                min="0"
                value={feeStr}
                onChange={(e) => {
                  setFeeTouched(true);
                  setFeeStr(e.target.value);
                }}
                placeholder={String(autoFee)}
              />
            </Field>
          </div>

          <Field label="رقم الخط / الفاتورة / ملاحظة (اختياري)">
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={`مثال: ${serviceObj.label}`}
            />
          </Field>

          {/* Compact fixed 3-column summary */}
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-border bg-surface-subtle/60 p-2.5 text-center text-[11px]">
            <div className="min-w-0">
              <p className="text-[10px] text-muted-foreground truncate">المطلوب كاش</p>
              <p className="font-black text-primary num truncate">
                {formatCurrency(totalFromCustomer)}
              </p>
            </div>
            <div className="min-w-0 border-x border-border/60 px-1">
              <p className="text-[10px] text-muted-foreground truncate">المكنة بعد العملية</p>
              <p
                className={`font-black num truncate ${
                  nextMachine < 0 ? "text-destructive" : "text-foreground"
                }`}
              >
                {formatCurrency(nextMachine)}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-[10px] text-muted-foreground truncate">الدرج بعد العملية</p>
              <p className="font-black text-emerald-600 dark:text-emerald-400 num truncate">
                {formatCurrency(nextCash)}
              </p>
            </div>
          </div>

          {insufficientMachine && (
            <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-[11px] font-bold text-destructive text-center">
              العملية مرفوضة: رصيد المكنة المتاح ({formatCurrency(currentMachine)}) لا يكفي لتنفيذ {formatCurrency(amount)} — غذّيه من «عمليات سريعة ← تغذية / مصروف».
            </p>
          )}

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              إلغاء
            </Button>
            <Button type="submit" disabled={amount <= 0 || insufficientMachine || saving} loading={saving}>
              تنفيذ وتحصيل {amount > 0 ? formatCurrency(totalFromCustomer) : ""}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function QuickTreasuryEntryDialog({
  open,
  onOpenChange,
  shiftId,
  currentCash,
  currentWallet,
  currentMachine,
  onSaved,
}: CommonProps) {
  const [kind, setKind] = useState<"expense" | "deposit" | "fund_machine">("expense");
  const [source, setSource] = useState<TreasuryAccount>("cash");
  const [amountStr, setAmountStr] = useState("");
  const [title, setTitle] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setAmountStr("");
      setTitle("");
    }
  }, [open]);

  const amount = Math.max(0, Number(amountStr) || 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (amount <= 0) {
      toast.error("أدخل مبلغاً صحيحاً أكبر من صفر");
      return;
    }

    const label =
      title.trim() ||
      (kind === "expense"
        ? "مصروف سريع"
        : kind === "deposit"
          ? "إيداع في الحساب"
          : "تغذية المكنة من الدرج");

    const eventDraft = {
      kind,
      source: kind === "fund_machine" ? ("cash" as const) : source,
      amount,
      fee: 0,
    };
    const validationError = validateTreasuryEvent(eventDraft, {
      cash: currentCash,
      wallet: currentWallet,
      machine: currentMachine,
    });
    if (validationError) {
      toast.error(validationError);
      return;
    }

    const mirroredExpense =
      (kind === "expense" || kind === "deposit") && source !== "machine"
        ? {
            kind,
            category: kind === "deposit" ? ("other" as const) : ("supplies" as const),
            title: label,
            amount,
            method: source === "wallet" ? ("wallet" as const) : ("cash" as const),
            note: `[${TREASURY_ACCOUNT_LABEL[source]}]`,
            created_by: "نقطة البيع",
          }
        : undefined;

    if (saving) return;
    setSaving(true);
    try {
      const event = await addTreasuryEventDurable(
        {
          shiftId,
          ...eventDraft,
          cashierName: cashierName ?? "الكاشير",
          note: label,
        },
        mirroredExpense,
      );
      toast.success(`تم حفظ الحركة على القرص · إيصال ${event.receiptNo}`);
      onSaved();
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر حفظ حركة الخزينة.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto overflow-x-hidden p-5">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Landmark className="size-4.5 text-sky-600 dark:text-sky-400" />
            إيداع / مصروف / تغذية المكنة
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3.5 min-w-0">
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setKind("expense")}
              className={`rounded-xl border px-2 py-2 text-xs font-bold transition ${
                kind === "expense"
                  ? "border-destructive bg-destructive/10 text-destructive"
                  : "border-border bg-surface text-muted-foreground hover:bg-surface-subtle"
              }`}
            >
              مصروف / سحب
            </button>
            <button
              type="button"
              onClick={() => setKind("deposit")}
              className={`rounded-xl border px-2 py-2 text-xs font-bold transition ${
                kind === "deposit"
                  ? "border-emerald-600 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-border bg-surface text-muted-foreground hover:bg-surface-subtle"
              }`}
            >
              إيداع جديد
            </button>
            <button
              type="button"
              onClick={() => setKind("fund_machine")}
              className={`rounded-xl border px-2 py-2 text-xs font-bold transition ${
                kind === "fund_machine"
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-surface text-muted-foreground hover:bg-surface-subtle"
              }`}
            >
              تغذية المكنة
            </button>
          </div>

          {kind !== "fund_machine" ? (
            <Field label={kind === "expense" ? "يُخصم من:" : "يُضاف إلى:"}>
              <div className="grid grid-cols-3 gap-2">
                {(["cash", "wallet", "machine"] as TreasuryAccount[]).map((acc) => (
                  <button
                    key={acc}
                    type="button"
                    onClick={() => setSource(acc)}
                    className={`rounded-lg border px-2 py-2 text-[11px] font-bold transition ${
                      source === acc
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-surface hover:bg-surface-subtle"
                    }`}
                  >
                    {acc === "cash" ? "الدرج (كاش)" : acc === "wallet" ? "المحفظة" : "المكنة"}
                  </button>
                ))}
              </div>
            </Field>
          ) : (
            <p className="rounded-xl border border-primary/25 bg-primary/5 px-3 py-2 text-xs text-foreground">
              سيتم خصم المبلغ من <strong>الدرج النقدي (كاش)</strong> وإضافته مباشرة إلى{" "}
              <strong>رصيد المكنة</strong>.
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="المبلغ (ج.م)">
              <Input
                type="number"
                step="any"
                min="0"
                autoFocus
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder="0"
              />
            </Field>
            <Field label="الوصف / السبب">
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  kind === "expense"
                    ? "مثال: كهرباء، شاي..."
                    : kind === "deposit"
                      ? "مثال: زيادة عهدة"
                      : "مثال: شحن فوري"
                }
              />
            </Field>
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              إلغاء
            </Button>
            <Button type="submit" disabled={amount <= 0 || saving} loading={saving}>
              حفظ الحركة
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface TreasuryHistoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canVoid: boolean;
  actorName: string;
  onSaved: () => void;
}

function treasuryEventKindLabel(event: TreasuryEvent): string {
  switch (event.kind) {
    case "machine_tx":
      return "عملية ماكينة";
    case "wallet_withdraw":
      return "استلام على المحفظة";
    case "wallet_deposit":
      return "إرسال من المحفظة";
    case "fund_machine":
      return "تغذية المكنة من الدرج";
    case "expense":
      return "مصروف";
    case "deposit":
      return "إيداع";
    case "withdraw":
      return "سحب";
  }
}

function treasuryEventCanBeVoided(event: TreasuryEvent): boolean {
  if (
    (event.kind === "expense" || event.kind === "deposit") &&
    event.source === "machine"
  ) {
    // Machine-account entries have no separate ExpenseRecord mirror.
    return true;
  }
  return (
    event.kind === "machine_tx" ||
    event.kind === "wallet_withdraw" ||
    event.kind === "wallet_deposit" ||
    event.kind === "fund_machine"
  );
}

export function TreasuryHistoryDialog({
  open,
  onOpenChange,
  canVoid,
  actorName,
  onSaved,
}: TreasuryHistoryDialogProps) {
  const [events, setEvents] = useState<TreasuryEvent[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<TreasuryEvent | null>(null);
  const [reason, setReason] = useState("تصحيح حركة مسجلة بالخطأ");
  const [saving, setSaving] = useState(false);

  const refresh = () => setEvents(getTreasuryEvents());

  useEffect(() => {
    if (open) {
      refresh();
      setSelectedEvent(null);
      setReason("تصحيح حركة مسجلة بالخطأ");
    }
  }, [open]);

  const handleVoid = async () => {
    if (!selectedEvent || !canVoid || !reason.trim() || saving) return;
    setSaving(true);
    try {
      const voided = await voidTreasuryEventDurable(
        selectedEvent.id,
        reason.trim(),
        actorName || "إدارة النظام",
      );
      if (!voided) {
        toast.error("الحركة غير موجودة أو سبق إلغاؤها.");
        return;
      }
      toast.success("تم إلغاء الحركة وحفظ أثر الإلغاء على القرص.");
      setSelectedEvent(null);
      refresh();
      onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر إلغاء الحركة.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="size-5 text-primary" />
            سجل حركات الخزينة والماكينة
          </DialogTitle>
          <p className="text-xs text-muted-foreground">
            يعرض الإيصالات والحركات المسجلة، بما فيها الحركات الملغاة. هذا السجل لا ينفذ الشحن
            الإلكتروني لدى مزود الخدمة.
          </p>
        </DialogHeader>

        <div className="max-h-[52vh] space-y-2 overflow-y-auto pe-1">
          {events.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
              لا توجد حركات خزينة مسجلة حتى الآن.
            </div>
          ) : (
            events.map((event) => {
              const serviceLabel = MACHINE_SERVICES.find((service) => service.id === event.serviceType)?.label;
              const voidable = treasuryEventCanBeVoided(event);
              return (
                <div key={event.id} className="rounded-xl border border-border bg-card p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-black text-sm num">{event.receiptNo ?? "—"}</span>
                      <span
                        className={
                          event.voided_at
                            ? "rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-bold text-destructive"
                            : "rounded-full bg-success/10 px-2 py-0.5 text-[10px] font-bold text-success"
                        }
                      >
                        {event.voided_at ? "ملغاة" : "مسجلة"}
                      </span>
                    </div>
                    <span className="text-[11px] text-muted-foreground">
                      {new Date(event.created_at).toLocaleString("ar-EG")}
                    </span>
                  </div>
                  <p className="mt-1 text-sm font-bold">
                    {treasuryEventKindLabel(event)}
                    {serviceLabel ? ` · ${serviceLabel}` : ""}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">{event.note}</p>
                  <div className="mt-2 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                    <div>
                      <span className="block text-muted-foreground">قيمة العملية</span>
                      <strong className="num">{formatCurrency(event.amount)}</strong>
                    </div>
                    <div>
                      <span className="block text-muted-foreground">العمولة</span>
                      <strong className="num">{formatCurrency(event.fee)}</strong>
                    </div>
                    <div>
                      <span className="block text-muted-foreground">الحساب</span>
                      <strong>{TREASURY_ACCOUNT_LABEL[event.source]}</strong>
                    </div>
                    <div>
                      <span className="block text-muted-foreground">الموظف</span>
                      <strong>{event.cashierName || "غير محدد"}</strong>
                    </div>
                  </div>
                  {event.voided_at && (
                    <p className="mt-2 rounded-lg bg-destructive/5 px-2.5 py-2 text-[11px] text-destructive">
                      ألغيت بواسطة {event.voided_by || "غير محدد"} · السبب: {event.void_reason || "غير مسجل"}
                    </p>
                  )}
                  {!event.voided_at && canVoid && voidable && (
                    <div className="mt-2 flex justify-end">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 gap-1.5 text-destructive hover:text-destructive"
                        onClick={() => setSelectedEvent(event)}
                      >
                        <XCircle className="size-3.5" />
                        إلغاء الحركة
                      </Button>
                    </div>
                  )}
                  {!event.voided_at && !voidable && (
                    <p className="mt-2 text-[10px] text-muted-foreground">
                      إلغاء هذا النوع يتم من سجل المصروفات المرتبط به حتى تُحدّث الدفاتر معًا.
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>

        {selectedEvent && (
          <div className="space-y-3 rounded-xl border border-destructive/30 bg-destructive/5 p-3">
            <p className="text-sm font-bold text-destructive">
              تأكيد إلغاء الإيصال {selectedEvent.receiptNo}
            </p>
            <p className="text-xs text-muted-foreground">
              سيُستبعد أثر الحركة من أرصدة الوردية والتقارير، وسيظل الإيصال محفوظًا في سجل المراجعة.
              لا تستخدم الإلغاء إذا كانت الخدمة قد نُفذت فعليًا لدى مزود خارجي إلا بعد تسوية أثرها.
            </p>
            <Field label="سبب الإلغاء">
              <Input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={180} />
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={saving} onClick={() => setSelectedEvent(null)}>
                رجوع
              </Button>
              <Button
                type="button"
                variant="destructive"
                loading={saving}
                disabled={!reason.trim() || saving}
                onClick={() => void handleVoid()}
              >
                تأكيد الإلغاء
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

