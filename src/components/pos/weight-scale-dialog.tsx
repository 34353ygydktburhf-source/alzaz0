import { Banknote, Minus, Plus, RotateCcw, Scale, Weight } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Field } from "@/components/app/field";
import { Money } from "@/components/app/money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { Product } from "@/lib/catalog";
import { formatNumber } from "@/lib/format";
import { round2, round3, weightFromAmount } from "@/lib/pos";
import { getEffectiveProductPrice } from "@/lib/product-discounts";
import { cn } from "@/lib/utils";

const QUICK_WEIGHTS = [
  { label: "تُمن", sub: "125 جم", kg: 0.125 },
  { label: "ربع كيلو", sub: "250 جم", kg: 0.25 },
  { label: "نصف كيلو", sub: "500 جم", kg: 0.5 },
  { label: "إلا ربع", sub: "750 جم", kg: 0.75 },
  { label: "1 كيلو", sub: "1000 جم", kg: 1 },
  { label: "1.5 كيلو", sub: "1500 جم", kg: 1.5 },
  { label: "2 كيلو", sub: "2000 جم", kg: 2 },
  { label: "5 كيلو", sub: "5000 جم", kg: 5 },
] as const;

const QUICK_AMOUNTS = [10, 20, 25, 50, 100, 150, 200, 500] as const;

export function WeightScaleDialog({
  product,
  onConfirm,
  onClose,
}: {
  product: Product;
  onConfirm: (weightKg: number) => void;
  onClose: () => void;
}) {
  const eff = getEffectiveProductPrice(product);
  const pricePerKilo = eff.effectivePrice;

  const [mode, setMode] = useState<"weight" | "amount">("weight");
  const [kgInput, setKgInput] = useState("1");
  const [gramsInput, setGramsInput] = useState("1000");
  const [amountInput, setAmountInput] = useState(() => String(round2(pricePerKilo)));

  const weightKg = round3(Number(kgInput) || 0);
  const weightGrams = Math.round(weightKg * 1000);
  const calculatedTotal = round2(weightKg * pricePerKilo);
  const exceedsStock = weightKg > product.stock;
  const invalid = pricePerKilo <= 0 || weightKg <= 0 || exceedsStock;
  const stockPct =
    product.stock > 0 ? Math.min(100, Math.round((weightKg / product.stock) * 100)) : 100;

  const applyKg = (kg: number) => {
    const cleanKg = round3(Math.max(0, kg));
    setKgInput(cleanKg ? String(cleanKg) : "");
    setGramsInput(cleanKg ? String(Math.round(cleanKg * 1000)) : "");
    setAmountInput(cleanKg ? String(round2(cleanKg * pricePerKilo)) : "");
  };

  const handleKgChange = (val: string) => {
    setKgInput(val);
    const num = Number(val);
    if (Number.isFinite(num) && num >= 0) {
      setGramsInput(val === "" ? "" : String(Math.round(num * 1000)));
      setAmountInput(val === "" ? "" : String(round2(num * pricePerKilo)));
    }
  };

  const handleGramsChange = (val: string) => {
    setGramsInput(val);
    const g = Number(val);
    if (Number.isFinite(g) && g >= 0) {
      const kg = round3(g / 1000);
      setKgInput(val === "" ? "" : String(kg));
      setAmountInput(val === "" ? "" : String(round2(kg * pricePerKilo)));
    }
  };

  const handleAmountChange = (val: string) => {
    setAmountInput(val);
    const money = Number(val);
    if (pricePerKilo > 0 && Number.isFinite(money) && money >= 0) {
      const kg = round3(weightFromAmount(money, pricePerKilo));
      setKgInput(val === "" ? "" : String(kg));
      setGramsInput(val === "" ? "" : String(Math.round(kg * 1000)));
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!invalid) onConfirm(weightKg);
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl max-h-[92dvh] flex flex-col overflow-hidden p-0">
        <DialogHeader className="px-5 pt-4 pb-3 border-b border-border/60 shrink-0">
          <div className="flex items-center justify-between gap-2 pe-6">
            <DialogTitle className="flex items-center gap-2 text-base font-black">
              <span className="flex size-8 items-center justify-center rounded-xl bg-info/15 text-info border border-info/25">
                <Scale className="size-4" />
              </span>
              <span className="truncate">{product.name}</span>
            </DialogTitle>
            <div className="flex items-center gap-1.5 shrink-0">
              {eff.hasDiscount && (
                <Badge variant="success" className="text-[10px]">
                  عرض
                </Badge>
              )}
              <Badge variant="info" className="num font-bold">
                <Money value={pricePerKilo} className="text-xs" /> / كيلو
              </Badge>
            </div>
          </div>
        </DialogHeader>

        <form
          id="weight-scale-form"
          onSubmit={submit}
          className="flex-1 overflow-y-auto no-scrollbar px-5 py-4 space-y-4"
        >
          {/* ── Digital Scale LCD Readout Widget ── */}
          <div
            className={cn(
              "rounded-2xl border-2 p-4 transition-colors shadow-inner",
              exceedsStock
                ? "border-destructive/50 bg-destructive/10"
                : "border-slate-700/40 bg-slate-900 text-white dark:bg-slate-950",
            )}
          >
            <div className="grid grid-cols-3 items-center gap-2">
              {/* Weight Readout */}
              <div className="col-span-2 space-y-0.5">
                <span
                  className={cn(
                    "text-[10px] font-bold uppercase tracking-wider block",
                    exceedsStock ? "text-destructive" : "text-emerald-400",
                  )}
                >
                  {exceedsStock ? "تحذير: الوزن يتجاوز المخزون!" : "قراءة الميزان الرقمي"}
                </span>
                <div className="flex items-baseline gap-2">
                  <span
                    className={cn(
                      "num text-3xl sm:text-4xl font-black tracking-tight font-mono",
                      exceedsStock ? "text-destructive" : "text-white",
                    )}
                  >
                    {weightKg.toFixed(3)}
                  </span>
                  <span
                    className={cn(
                      "text-xs font-bold",
                      exceedsStock ? "text-destructive" : "text-slate-300",
                    )}
                  >
                    كجم
                  </span>
                </div>
                <span
                  className={cn(
                    "text-[11px] num block",
                    exceedsStock ? "text-destructive/80" : "text-slate-400",
                  )}
                >
                  يعادل {formatNumber(weightGrams)} جرام
                </span>
              </div>

              {/* Total Price Readout */}
              <div className="text-end border-s border-white/10 ps-3">
                <span
                  className={cn(
                    "text-[10px] block mb-0.5",
                    exceedsStock ? "text-destructive" : "text-slate-400",
                  )}
                >
                  السعر المطلوب
                </span>
                <span
                  className={cn(
                    "num text-2xl font-black font-mono block",
                    exceedsStock ? "text-destructive" : "text-amber-400",
                  )}
                >
                  {formatNumber(calculatedTotal, 2)}
                </span>
                <span
                  className={cn(
                    "text-[10px] font-bold",
                    exceedsStock ? "text-destructive" : "text-slate-300",
                  )}
                >
                  جنيه مصري
                </span>
              </div>
            </div>

            {/* Stock Capacity Bar */}
            <div className="mt-3 pt-2.5 border-t border-white/10 space-y-1">
              <div className="flex items-center justify-between text-[10px]">
                <span className={exceedsStock ? "text-destructive font-bold" : "text-slate-300"}>
                  المتاح بالمخزون:{" "}
                  <strong className="num">
                    {formatNumber(product.stock, 3).replace(/[.,٫]0+$/, "")}
                  </strong>{" "}
                  كجم
                </span>
                <button
                  type="button"
                  onClick={() => applyKg(0)}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold text-slate-300 hover:bg-white/10 transition"
                >
                  <RotateCcw className="size-2.5" />
                  <span>تصفير</span>
                </button>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className={cn(
                    "h-full rounded-full transition-all duration-200",
                    exceedsStock
                      ? "bg-destructive"
                      : stockPct > 80
                        ? "bg-amber-400"
                        : "bg-emerald-400",
                  )}
                  style={{ width: `${stockPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* ── Input Mode Switcher ── */}
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-surface-subtle p-1 border border-border">
            <button
              type="button"
              onClick={() => setMode("weight")}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-extrabold transition-colors",
                mode === "weight"
                  ? "bg-surface text-primary shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Weight className="size-3.5" />
              <span>الحساب بالوزن (كيلو / جرام)</span>
            </button>
            <button
              type="button"
              onClick={() => setMode("amount")}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-extrabold transition-colors",
                mode === "amount"
                  ? "bg-surface text-primary shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Banknote className="size-3.5" />
              <span>الحساب بالمبلغ (بالفلوس)</span>
            </button>
          </div>

          {mode === "weight" ? (
            <div className="space-y-3">
              {/* Quick Weight Grid with Live Price */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {QUICK_WEIGHTS.map((w) => {
                  const active = Math.abs(weightKg - w.kg) < 0.001;
                  const disabled = w.kg > product.stock;
                  const presetPrice = round2(w.kg * pricePerKilo);
                  return (
                    <button
                      key={w.kg}
                      type="button"
                      disabled={disabled}
                      onClick={() => applyKg(w.kg)}
                      className={cn(
                        "flex flex-col items-center justify-center rounded-xl border px-2 py-2 text-center transition-colors",
                        active
                          ? "border-primary bg-primary-soft text-primary ring-1 ring-primary/30"
                          : "border-border bg-surface hover:bg-surface-subtle",
                        disabled && "opacity-40 cursor-not-allowed",
                      )}
                    >
                      <span className="text-xs font-extrabold">{w.label}</span>
                      <span className="text-[10px] text-muted-foreground num">
                        {w.sub} · {formatNumber(presetPrice)} ج.م
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Fine Tune + Synced Kilo / Grams Inputs */}
              <div className="grid gap-3 sm:grid-cols-2 items-end">
                <Field label="الوزن بالكيلو (كجم)">
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="secondary"
                      size="icon"
                      onClick={() => applyKg(weightKg - 0.1)}
                      title="إنقاص 100 جرام"
                      className="shrink-0"
                    >
                      <Minus className="size-4" />
                    </Button>
                    <Input
                      type="number"
                      min="0"
                      step="0.001"
                      value={kgInput}
                      onChange={(e) => handleKgChange(e.target.value)}
                      className="text-center font-bold"
                      autoFocus
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="icon"
                      onClick={() => applyKg(weightKg + 0.1)}
                      title="زيادة 100 جرام"
                      className="shrink-0"
                    >
                      <Plus className="size-4" />
                    </Button>
                  </div>
                </Field>

                <Field label="أو بالجرام (جم)">
                  <Input
                    type="number"
                    min="0"
                    step="1"
                    value={gramsInput}
                    onChange={(e) => handleGramsChange(e.target.value)}
                    className="text-center font-bold"
                  />
                </Field>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Quick Amount Pills */}
              <div className="grid grid-cols-4 gap-2">
                {QUICK_AMOUNTS.map((amt) => {
                  const estKg = weightFromAmount(amt, pricePerKilo);
                  const disabled = estKg > product.stock;
                  const active = Math.abs((Number(amountInput) || 0) - amt) < 0.01;
                  return (
                    <button
                      key={amt}
                      type="button"
                      disabled={disabled}
                      onClick={() => handleAmountChange(String(amt))}
                      className={cn(
                        "flex flex-col items-center justify-center rounded-xl border px-2 py-2 text-center transition-colors",
                        active
                          ? "border-primary bg-primary-soft text-primary ring-1 ring-primary/30"
                          : "border-border bg-surface hover:bg-surface-subtle",
                        disabled && "opacity-40 cursor-not-allowed",
                      )}
                    >
                      <span className="text-xs font-black num">{amt} ج.م</span>
                      <span className="text-[10px] text-muted-foreground num">
                        ≈ {Math.round(estKg * 1000)} جم
                      </span>
                    </button>
                  );
                })}
              </div>

              <Field label="أدخل المبلغ المطلوب بالفلوس (ج.م)">
                <Input
                  type="number"
                  min="0"
                  step="0.5"
                  value={amountInput}
                  onChange={(e) => handleAmountChange(e.target.value)}
                  className="text-center text-base font-black"
                  autoFocus
                />
              </Field>
            </div>
          )}
        </form>

        <DialogFooter className="px-5 py-3 border-t border-border/60 bg-surface-subtle/30 shrink-0">
          <Button type="button" variant="secondary" onClick={onClose}>
            إلغاء
          </Button>
          <Button
            type="submit"
            form="weight-scale-form"
            disabled={invalid}
            className="gap-2 font-bold"
          >
            <Scale className="size-4" />
            <span>إضافة للفاتورة ({formatNumber(calculatedTotal, 2)} ج.م)</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
