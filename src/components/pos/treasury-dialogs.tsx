import { ArrowDownLeft, ArrowUpRight, Landmark, Smartphone, Wallet } from "lucide-react";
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
const round2 = (n: number) => Math.round(n * 100) / 100;
import { addMockExpense } from "@/lib/mock-data";
import {
  addTreasuryEvent,
  calcTierFee,
  getMachineTiers,
  getWalletTiers,
  MACHINE_SERVICES,
  TREASURY_ACCOUNT_LABEL,
  type TreasuryAccount,
} from "@/lib/treasury";

interface CommonProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shiftId: string;
  currentCash: number;
  currentWallet: number;
  currentMachine: number;
  onSaved: () => void;
}

export function WalletTransferDialog({
  open,
  onOpenChange,
  shiftId,
  currentCash,
  currentWallet,
  onSaved,
}: CommonProps) {
  const [mode, setMode] = useState<"withdraw" | "deposit">("withdraw");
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
  const autoFee = calcTierFee(amount, getWalletTiers());
  const fee = feeTouched ? Math.max(0, Number(feeStr) || 0) : autoFee;

  useEffect(() => {
    if (!feeTouched) {
      setFeeStr(amount > 0 ? String(autoFee) : "");
    }
  }, [amount, autoFee, feeTouched]);

  const nextCash = mode === "withdraw" ? round2(currentCash - amount) : round2(currentCash + amount + fee);
  const nextWallet = mode === "withdraw" ? round2(currentWallet + amount + fee) : round2(currentWallet - amount);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (amount <= 0) {
      toast.error("أدخل مبلغاً صحيحاً أكبر من صفر");
      return;
    }
    addTreasuryEvent({
      shiftId,
      kind: mode === "withdraw" ? "wallet_withdraw" : "wallet_deposit",
      source: "wallet",
      amount,
      fee,
      note:
        note.trim() ||
        (mode === "withdraw" ? "سحب نقدي من المحفظة" : "تحويل / إيداع إلى محفظة عميل"),
    });
    toast.success(
      mode === "withdraw"
        ? `تم تسجيل سحب ${formatCurrency(amount)} (عمولة ${formatCurrency(fee)})`
        : `تم تسجيل تحويل ${formatCurrency(amount)} (عمولة ${formatCurrency(fee)})`,
    );
    onSaved();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Wallet className="size-5 text-primary" />
            تحويل محفظة (خدمة سريعة)
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode("withdraw")}
              className={`flex flex-col items-center gap-1 rounded-xl border p-3 text-center transition ${
                mode === "withdraw"
                  ? "border-primary bg-primary/10 text-primary font-bold"
                  : "border-border bg-surface text-muted-foreground hover:bg-surface-subtle"
              }`}
            >
              <ArrowDownLeft className="size-4" />
              <span className="text-xs font-bold">سحب نقدي</span>
              <span className="text-[10px]">العميل يحوّلك ← تديه كاش</span>
            </button>
            <button
              type="button"
              onClick={() => setMode("deposit")}
              className={`flex flex-col items-center gap-1 rounded-xl border p-3 text-center transition ${
                mode === "deposit"
                  ? "border-primary bg-primary/10 text-primary font-bold"
                  : "border-border bg-surface text-muted-foreground hover:bg-surface-subtle"
              }`}
            >
              <ArrowUpRight className="size-4" />
              <span className="text-xs font-bold">تحويل / إيداع</span>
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
            <Field label="العمولة (تلقائية من الإعدادات)">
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

          {amount > 0 && (
            <div className="rounded-xl border border-border bg-surface-subtle/60 p-3 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-muted-foreground">تأثير الدرج النقدي:</span>
                <span className={`font-bold ${mode === "withdraw" ? "text-destructive" : "text-emerald-600"}`}>
                  {mode === "withdraw" ? `-${formatCurrency(amount)}` : `+${formatCurrency(amount + fee)}`} (المتبقي: {formatCurrency(nextCash)})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">تأثير المحفظة الإلكترونية:</span>
                <span className={`font-bold ${mode === "withdraw" ? "text-emerald-600" : "text-destructive"}`}>
                  {mode === "withdraw" ? `+${formatCurrency(amount + fee)}` : `-${formatCurrency(amount)}`} (المتبقي: {formatCurrency(nextWallet)})
                </span>
              </div>
              <div className="flex justify-between border-t border-border/60 pt-1.5">
                <span className="font-bold">صافي ربح العمولة:</span>
                <span className="font-bold text-primary">+{formatCurrency(fee)}</span>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              إلغاء
            </Button>
            <Button type="submit" disabled={amount <= 0}>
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
  currentMachine,
  onSaved,
}: CommonProps) {
  const [serviceId, setServiceId] = useState(MACHINE_SERVICES[0]?.id ?? "airtime");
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

  const serviceObj = MACHINE_SERVICES.find((s) => s.id === serviceId) ?? { id: "airtime", label: "شحن رصيد", shortDesc: "" };
  const nextMachine = round2(currentMachine - amount);
  const nextCash = round2(currentCash + amount + fee);
  const totalFromCustomer = round2(amount + fee);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (amount <= 0) {
      toast.error("أدخل قيمة المعاملة");
      return;
    }
    addTreasuryEvent({
      shiftId,
      kind: "machine_tx",
      source: "machine",
      amount,
      fee,
      serviceType: serviceObj.id,
      note: note.trim() || serviceObj.label,
    });
    toast.success(
      `تم تنفيذ ${serviceObj.label}: المطلوب من العميل ${formatCurrency(totalFromCustomer)} (ربح ${formatCurrency(fee)})`,
    );
    onSaved();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center justify-between gap-2 pe-6">
            <span className="flex items-center gap-2">
              <Smartphone className="size-5 text-primary" />
              معاملات المكنة
            </span>
            <span className="text-xs font-bold text-muted-foreground">
              الرصيد الحالي: {formatCurrency(currentMachine)}
            </span>
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {MACHINE_SERVICES.map((srv) => (
              <button
                key={srv.id}
                type="button"
                onClick={() => setServiceId(srv.id)}
                className={`rounded-xl border p-2.5 text-right transition ${
                  serviceId === srv.id
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-surface hover:bg-surface-subtle text-foreground"
                }`}
              >
                <p className="text-xs font-bold leading-snug">{srv.label}</p>
                <p className="text-[10px] text-muted-foreground truncate mt-0.5">{srv.shortDesc}</p>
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

          {amount > 0 && (
            <div className="rounded-xl border border-border bg-surface-subtle/60 p-3 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-muted-foreground">المطلوب من العميل كاش:</span>
                <span className="text-sm font-black text-primary">
                  {formatCurrency(totalFromCustomer)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">خصم من رصيد المكنة:</span>
                <span className={`font-bold ${nextMachine < 0 ? "text-destructive" : "text-foreground"}`}>
                  -{formatCurrency(amount)} (المتبقي: {formatCurrency(nextMachine)})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">إضافة للدرج النقدي:</span>
                <span className="font-bold text-emerald-600">
                  +{formatCurrency(totalFromCustomer)} (المتبقي: {formatCurrency(nextCash)})
                </span>
              </div>
              {nextMachine < 0 && (
                <p className="text-[11px] font-bold text-destructive pt-1">
                  تنبيه: رصيد المكنة الحالي أقل من قيمة المعاملة — يمكنك تغذيته من زر «إيداع / مصروف».
                </p>
              )}
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              إلغاء
            </Button>
            <Button type="submit" disabled={amount <= 0}>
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
  onSaved,
}: CommonProps) {
  const [kind, setKind] = useState<"expense" | "deposit" | "fund_machine">("expense");
  const [source, setSource] = useState<TreasuryAccount>("cash");
  const [amountStr, setAmountStr] = useState("");
  const [title, setTitle] = useState("");

  useEffect(() => {
    if (open) {
      setAmountStr("");
      setTitle("");
    }
  }, [open]);

  const amount = Math.max(0, Number(amountStr) || 0);

  const handleSubmit = (e: React.FormEvent) => {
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

    addTreasuryEvent({
      shiftId,
      kind,
      source: kind === "fund_machine" ? "cash" : source,
      amount,
      fee: 0,
      note: label,
    });

    if (kind === "expense" || kind === "deposit") {
      const expenseMethod = source === "wallet" ? "wallet" : "cash";
      if (source !== "machine") {
        addMockExpense({
          kind,
          category: kind === "deposit" ? "other" : "supplies",
          title: label,
          amount,
          method: expenseMethod,
          note: `[${TREASURY_ACCOUNT_LABEL[source]}]`,
          created_by: "نقطة البيع",
        });
      }
    }

    toast.success("تم تسجيل الحركة وتحديث الأرصدة لحظياً");
    onSaved();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Landmark className="size-5 text-primary" />
            إيداع / مصروف / تغذية المكنة
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setKind("expense")}
              className={`rounded-xl border px-2 py-2.5 text-xs font-bold transition ${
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
              className={`rounded-xl border px-2 py-2.5 text-xs font-bold transition ${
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
              className={`rounded-xl border px-2 py-2.5 text-xs font-bold transition ${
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
                  ? "مثال: كهرباء، شاي، مشتريات..."
                  : kind === "deposit"
                    ? "مثال: زيادة عهدة / إيداع رأس مال"
                    : "مثال: شحن رصيد مكنة فوري"
              }
            />
          </Field>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              إلغاء
            </Button>
            <Button type="submit" disabled={amount <= 0}>
              حفظ الحركة
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
