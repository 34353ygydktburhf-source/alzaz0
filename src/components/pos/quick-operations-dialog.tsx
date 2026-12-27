import { useEffect, useState, type FormEvent } from "react";
import { ArrowDownLeft, ArrowUpRight, Landmark, PackagePlus, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatMoney } from "@/lib/format";
import { addMockExpense } from "@/lib/mock-data";
import { round2, type CartLine } from "@/lib/pos";
import {
  addTreasuryEvent,
  calcTierFee,
  getWalletTiers,
  TREASURY_ACCOUNT_LABEL,
  type TreasuryAccount,
} from "@/lib/treasury";
import { cn } from "@/lib/utils";

export type QuickOperationTab = "quick-item" | "wallet" | "entry";

interface QuickOperationsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTab?: QuickOperationTab;
  shiftId: string;
  currentCash: number;
  currentWallet: number;
  currentMachine: number;
  onAddQuickItem: (line: CartLine) => void;
  onSaved: () => void;
  canManageExpenses?: boolean;
}

export function QuickOperationsDialog({
  open,
  onOpenChange,
  initialTab = "quick-item",
  shiftId,
  currentCash,
  currentWallet,
  currentMachine,
  onAddQuickItem,
  onSaved,
  canManageExpenses = true,
}: QuickOperationsDialogProps) {
  const [tab, setTab] = useState<QuickOperationTab>(initialTab);

  // Quick item state
  const [itemKind, setItemKind] = useState<"item" | "service">("item");
  const [itemName, setItemName] = useState("");
  const [itemPrice, setItemPrice] = useState("");
  const [itemQty, setItemQty] = useState("1");
  const [itemUnit, setItemUnit] = useState("قطعة");

  // Wallet transfer state
  const [walletMode, setWalletMode] = useState<"withdraw" | "deposit">("withdraw");
  const [walletAmountStr, setWalletAmountStr] = useState("");
  const [walletFeeStr, setWalletFeeStr] = useState("");
  const [walletFeeTouched, setWalletFeeTouched] = useState(false);
  const [walletNote, setWalletNote] = useState("");

  // Treasury entry state
  const [entryKind, setEntryKind] = useState<"expense" | "deposit" | "fund_machine">("expense");
  const [entrySource, setEntrySource] = useState<TreasuryAccount>("cash");
  const [entryAmountStr, setEntryAmountStr] = useState("");
  const [entryTitle, setEntryTitle] = useState("");

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setItemName("");
      setItemPrice("");
      setItemQty("1");
      setWalletAmountStr("");
      setWalletFeeStr("");
      setWalletFeeTouched(false);
      setWalletNote("");
      setEntryAmountStr("");
      setEntryTitle("");
    }
  }, [open, initialTab]);

  const walletAmount = Math.max(0, Number(walletAmountStr) || 0);
  const autoFee = calcTierFee(walletAmount, getWalletTiers());
  const walletFee = walletFeeTouched ? Math.max(0, Number(walletFeeStr) || 0) : autoFee;

  useEffect(() => {
    if (!walletFeeTouched) {
      setWalletFeeStr(walletAmount > 0 ? String(autoFee) : "");
    }
  }, [walletAmount, autoFee, walletFeeTouched]);

  const nextCashWallet =
    walletMode === "withdraw"
      ? round2(currentCash - walletAmount)
      : round2(currentCash + walletAmount + walletFee);
  const nextWallet =
    walletMode === "withdraw"
      ? round2(currentWallet + walletAmount + walletFee)
      : round2(currentWallet - walletAmount);

  const insufficientCashForWithdraw = walletMode === "withdraw" && walletAmount > 0 && nextCashWallet < 0;
  const insufficientWalletForDeposit = walletMode === "deposit" && walletAmount > 0 && nextWallet < 0;
  const walletBlocked = insufficientCashForWithdraw || insufficientWalletForDeposit;

  const entryAmount = Math.max(0, Number(entryAmountStr) || 0);

  const handleQuickItemSubmit = (e: FormEvent) => {
    e.preventDefault();
    const pVal = Number(itemPrice);
    const qVal = Number(itemQty);
    if (!itemName.trim()) {
      toast.error("يرجى كتابة اسم الصنف أو الخدمة");
      return;
    }
    if (Number.isNaN(pVal) || pVal < 0) {
      toast.error("يرجى إدخال سعر صحيح");
      return;
    }
    if (Number.isNaN(qVal) || qVal <= 0) {
      toast.error("يرجى إدخال كمية صحيحة أكبر من صفر");
      return;
    }
    const newLine: CartLine = {
      productId: (itemKind === "service" ? "service-" : "custom-") + Date.now(),
      name: itemName.trim(),
      price: round2(pVal),
      quantity: round2(qVal),
      unit: itemUnit.trim() || (itemKind === "service" ? "خدمة" : "قطعة"),
      stock: 99999,
    };
    onAddQuickItem(newLine);
    toast.success(`تمت إضافة "${newLine.name}" إلى الفاتورة`);
    onOpenChange(false);
  };

  const handleWalletSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (walletAmount <= 0) {
      toast.error("أدخل مبلغاً صحيحاً أكبر من صفر");
      return;
    }
    if (insufficientCashForWithdraw) {
      toast.error(
        `لا يمكن تنفيذ السحب: الكاش المتاح في الدرج (${formatMoney(currentCash)}) أقل من المطلوب (${formatMoney(walletAmount)})`,
      );
      return;
    }
    if (insufficientWalletForDeposit) {
      toast.error(
        `لا يمكن تنفيذ التحويل: رصيد المحفظة الحالي (${formatMoney(currentWallet)}) أقل من المطلوب (${formatMoney(walletAmount)})`,
      );
      return;
    }
    addTreasuryEvent({
      shiftId,
      kind: walletMode === "withdraw" ? "wallet_withdraw" : "wallet_deposit",
      source: "wallet",
      amount: walletAmount,
      fee: walletFee,
      note:
        walletNote.trim() ||
        (walletMode === "withdraw" ? "استلام على المحفظة ودفع كاش للعميل" : "إرسال من المحفظة وتحصيل كاش من العميل"),
    });
    toast.success(
      walletMode === "withdraw"
        ? `تم تسجيل استلام على المحفظة ${formatMoney(walletAmount)} (عمولة ${formatMoney(walletFee)})`
        : `تم تسجيل إرسال من المحفظة ${formatMoney(walletAmount)} (عمولة ${formatMoney(walletFee)})`,
    );
    onSaved();
    onOpenChange(false);
  };

  const handleEntrySubmit = (e: FormEvent) => {
    e.preventDefault();
    if (entryAmount <= 0) {
      toast.error("أدخل مبلغاً صحيحاً أكبر من صفر");
      return;
    }
    const label =
      entryTitle.trim() ||
      (entryKind === "expense"
        ? "مصروف سريع"
        : entryKind === "deposit"
          ? "إيداع في الحساب"
          : "تغذية المكنة من الدرج");

    addTreasuryEvent({
      shiftId,
      kind: entryKind,
      source: entryKind === "fund_machine" ? "cash" : entrySource,
      amount: entryAmount,
      fee: 0,
      note: label,
    });

    if (entryKind === "expense" || entryKind === "deposit") {
      const expenseMethod = entrySource === "wallet" ? "wallet" : "cash";
      if (entrySource !== "machine") {
        addMockExpense({
          kind: entryKind,
          category: entryKind === "deposit" ? "other" : "supplies",
          title: label,
          amount: entryAmount,
          method: expenseMethod,
          note: `[${TREASURY_ACCOUNT_LABEL[entrySource]}]`,
          created_by: "نقطة البيع",
        });
      }
    }

    toast.success("تم تسجيل الحركة وتحديث الأرصدة لحظياً");
    onSaved();
    onOpenChange(false);
  };

  const tabs: { id: QuickOperationTab; label: string; icon: typeof PackagePlus }[] = [
    { id: "quick-item", label: "منتج مؤقت", icon: PackagePlus },
    { id: "wallet", label: "تحويل محفظة", icon: Wallet },
    ...(canManageExpenses
      ? [{ id: "entry" as const, label: "تغذية / مصروف", icon: Landmark }]
      : []),
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto overflow-x-hidden p-5">
        <DialogHeader className="space-y-1">
          <DialogTitle className="text-base font-bold">العمليات السريعة</DialogTitle>
          <DialogDescription className="text-xs">
            أضف منتجاً مؤقتاً، أو سجّل تحويل محفظة، أو تغذية ومصروف من مكان واحد.
          </DialogDescription>
        </DialogHeader>

        {/* Smooth Unified Navigation Bar */}
        <div className={cn("grid gap-1 rounded-xl bg-muted/70 p-1 border border-border/60", tabs.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={cn(
                  "flex items-center justify-center gap-1.5 rounded-lg h-9 px-2 text-xs font-bold transition-all duration-150 cursor-pointer",
                  active
                    ? "bg-background text-foreground shadow-sm border border-border/60"
                    : "text-muted-foreground hover:text-foreground hover:bg-background/40",
                )}
              >
                <Icon className="size-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab 1: Quick Item / Service */}
        {tab === "quick-item" && (
          <form onSubmit={handleQuickItemSubmit} className="space-y-3.5 pt-1">
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted/60 p-1 border border-border/50">
              <button
                type="button"
                onClick={() => {
                  setItemKind("item");
                  setItemUnit("قطعة");
                }}
                className={cn(
                  "h-8 rounded-lg text-xs font-bold transition-all duration-150",
                  itemKind === "item"
                    ? "bg-background text-foreground shadow-sm border border-border/60"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                صنف مؤقت
              </button>
              <button
                type="button"
                onClick={() => {
                  setItemKind("service");
                  setItemUnit("خدمة");
                }}
                className={cn(
                  "h-8 rounded-lg text-xs font-bold transition-all duration-150",
                  itemKind === "service"
                    ? "bg-background text-foreground shadow-sm border border-border/60"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                خدمة سريعة
              </button>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">اسم الصنف أو الخدمة</Label>
              <Input
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                placeholder={itemKind === "service" ? "مثال: توصيل أو تغليف" : "مثال: صنف بدون باركود"}
                autoFocus
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">السعر</Label>
                <Input
                  type="number"
                  min="0"
                  step="any"
                  value={itemPrice}
                  onChange={(e) => setItemPrice(e.target.value)}
                  placeholder="0.00"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">الكمية</Label>
                <Input
                  type="number"
                  min="0.001"
                  step="any"
                  value={itemQty}
                  onChange={(e) => setItemQty(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">الوحدة</Label>
                <Input value={itemUnit} onChange={(e) => setItemUnit(e.target.value)} />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                إلغاء
              </Button>
              <Button type="submit" className="font-bold">
                إضافة للفاتورة
              </Button>
            </div>
          </form>
        )}

        {/* Tab 2: Wallet Transfer */}
        {tab === "wallet" && (
          <form onSubmit={handleWalletSubmit} className="space-y-3.5 pt-1">
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted/60 p-1 border border-border/50">
              <button
                type="button"
                onClick={() => setWalletMode("withdraw")}
                className={cn(
                  "flex flex-col items-center justify-center gap-0.5 py-2 px-2 rounded-lg text-xs font-bold transition-all duration-150",
                  walletMode === "withdraw"
                    ? "bg-background text-foreground shadow-sm border border-border/60"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span className="flex items-center gap-1">
                  <ArrowDownLeft className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                  استلام على المحفظة (تدفع كاش)
                </span>
                <span className="text-[10px] font-normal text-muted-foreground">المحفظة + • الدرج −</span>
              </button>
              <button
                type="button"
                onClick={() => setWalletMode("deposit")}
                className={cn(
                  "flex flex-col items-center justify-center gap-0.5 py-2 px-2 rounded-lg text-xs font-bold transition-all duration-150",
                  walletMode === "deposit"
                    ? "bg-background text-foreground shadow-sm border border-border/60"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span className="flex items-center gap-1">
                  <ArrowUpRight className="size-3.5 text-amber-600 dark:text-amber-400" />
                  إرسال من المحفظة (تاخد كاش)
                </span>
                <span className="text-[10px] font-normal text-muted-foreground">المحفظة − • الدرج +</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">المبلغ الأساسي</Label>
                <Input
                  type="number"
                  min="0"
                  step="any"
                  value={walletAmountStr}
                  onChange={(e) => setWalletAmountStr(e.target.value)}
                  placeholder="0.00"
                  autoFocus
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">العمولة (تلقائي)</Label>
                <Input
                  type="number"
                  min="0"
                  step="any"
                  value={walletFeeStr}
                  onChange={(e) => {
                    setWalletFeeTouched(true);
                    setWalletFeeStr(e.target.value);
                  }}
                  placeholder={String(autoFee)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">ملاحظة / رقم العميل (اختياري)</Label>
              <Input
                value={walletNote}
                onChange={(e) => setWalletNote(e.target.value)}
                placeholder="مثال: 010xxxxxxxx"
              />
            </div>

            <div className="grid grid-cols-3 gap-2 rounded-xl border border-border bg-muted/40 p-2.5 text-center">
              <div className="min-w-0">
                <p className="text-[10px] text-muted-foreground">الدرج بعد العملية</p>
                <p className="text-xs font-bold num truncate">{formatMoney(nextCashWallet)}</p>
              </div>
              <div className="min-w-0">
                <p className="text-[10px] text-muted-foreground">المحفظة بعد العملية</p>
                <p className="text-xs font-bold num truncate">{formatMoney(nextWallet)}</p>
              </div>
              <div className="min-w-0">
                <p className="text-[10px] text-muted-foreground">المكنة</p>
                <p className="text-xs font-bold num truncate">{formatMoney(currentMachine)}</p>
              </div>
            </div>
            {walletBlocked && (
              <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-[11px] font-bold text-destructive">
                {insufficientWalletForDeposit
                  ? `العملية مرفوضة: رصيد المحفظة المتاح (${formatMoney(currentWallet)}) لا يكفي لتحويل ${formatMoney(walletAmount)}.`
                  : `العملية مرفوضة: الكاش المتاح في الدرج (${formatMoney(currentCash)}) لا يكفي لصرف ${formatMoney(walletAmount)}.`}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                إلغاء
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="font-bold"
                disabled={walletAmount <= 0 || walletBlocked}
                onClick={() => {
                  const opKind = walletMode === "withdraw" ? "wallet_withdraw" : "wallet_deposit";
                  const label =
                    walletMode === "withdraw"
                      ? `سحب محفظة (${formatMoney(walletAmount)})`
                      : `تحويل محفظة (${formatMoney(walletAmount)})`;
                  const opNote =
                    walletNote.trim() ||
                    (walletMode === "withdraw"
                      ? "استلام على المحفظة ودفع كاش للعميل"
                      : "إرسال من المحفظة وتحصيل كاش من العميل");
                  onAddQuickItem({
                    productId: `wallet-${Date.now()}`,
                    name: label,
                    price: round2(walletFee),
                    quantity: 1,
                    unit: "خدمة",
                    stock: 99999,
                    treasuryOp: {
                      kind: opKind,
                      source: "wallet",
                      amount: walletAmount,
                      fee: round2(walletFee),
                      note: opNote,
                    },
                  });
                  toast.success(`تمت إضافة "${label}" للسلة — هتتنفذ عند إتمام البيع`);
                  onOpenChange(false);
                }}
              >
                إضافة للسلة
              </Button>
              <Button type="submit" className="font-bold" disabled={walletAmount <= 0 || walletBlocked}>
                تسجيل فوري
              </Button>
            </div>
          </form>
        )}

        {/* Tab 3: Treasury Entry (Expense / Deposit / Fund Machine) */}
        {tab === "entry" && (
          <form onSubmit={handleEntrySubmit} className="space-y-3.5 pt-1">
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted/60 p-1 border border-border/50">
              {(
                [
                  { id: "expense", label: "مصروف" },
                  { id: "deposit", label: "إيداع" },
                  { id: "fund_machine", label: "تغذية مكنة" },
                ] as const
              ).map((k) => (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => setEntryKind(k.id)}
                  className={cn(
                    "h-8 rounded-lg text-xs font-bold transition-all duration-150",
                    entryKind === k.id
                      ? "bg-background text-foreground shadow-sm border border-border/60"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {k.label}
                </button>
              ))}
            </div>

            {entryKind !== "fund_machine" && (
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted/40 p-1 border border-border/40">
                {(["cash", "wallet", "machine"] as TreasuryAccount[]).map((acc) => (
                  <button
                    key={acc}
                    type="button"
                    onClick={() => setEntrySource(acc)}
                    className={cn(
                      "h-8 rounded-lg text-xs font-semibold transition-all duration-150",
                      entrySource === acc
                        ? "bg-background text-foreground shadow-sm border border-border/60"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {TREASURY_ACCOUNT_LABEL[acc]}
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">المبلغ</Label>
                <Input
                  type="number"
                  min="0"
                  step="any"
                  value={entryAmountStr}
                  onChange={(e) => setEntryAmountStr(e.target.value)}
                  placeholder="0.00"
                  autoFocus
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">البيان / السبب</Label>
                <Input
                  value={entryTitle}
                  onChange={(e) => setEntryTitle(e.target.value)}
                  placeholder={
                    entryKind === "fund_machine"
                      ? "تغذية المكنة من الدرج"
                      : entryKind === "expense"
                        ? "مثال: كهرباء أو نقل"
                        : "مثال: عهدة إضافية"
                  }
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                إلغاء
              </Button>
              <Button type="submit" className="font-bold">
                حفظ الحركة
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
