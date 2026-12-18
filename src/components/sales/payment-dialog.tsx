import { useState } from "react";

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
import { PAYMENT_LABELS, type PaymentMethod } from "@/lib/pos";
import { paymentError } from "@/lib/sales";
import { getStoredMockUser } from "@/lib/mock-auth";

const METHODS: PaymentMethod[] = ["cash", "card", "wallet", "instapay", "transfer"];

/** Records a payment against an amount owed (customer credit or supplier payable). */
export function PaymentDialog({
  open,
  onOpenChange,
  title,
  description,
  owedLabel,
  owed,
  hint,
  submitLabel,
  loading,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: string | undefined;
  owedLabel: string;
  owed: number;
  hint?: string | undefined;
  submitLabel: string;
  loading?: boolean | undefined;
  onSubmit: (v: { amount: number; method: PaymentMethod; note: string }) => void;
}) {
  const isLocalMode = Boolean(getStoredMockUser());
  const [amount, setAmount] = useState(owed > 0 ? String(owed) : "");
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [note, setNote] = useState("");
  const value = Number(amount) || 0;
  const err = amount === "" ? null : paymentError(value, owed);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!paymentError(value, owed)) onSubmit({ amount: value, method, note });
          }}
        >
          <div className="flex items-center justify-between rounded-xl bg-surface-subtle p-3 text-sm">
            <span>{owedLabel}</span>
            <Money value={owed} />
          </div>
          <Field label="المبلغ">
            <Input
              type="number"
              min="0"
              step="0.01"
              inputSize="lg"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              autoFocus
            />
          </Field>
          {err && (
            <p role="alert" className="text-sm text-destructive">
              {err}
            </p>
          )}
          <Field label="طريقة الدفع">
            <Select value={method} onValueChange={(v) => setMethod(v as PaymentMethod)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {METHODS.map((m) => (
                  <SelectItem key={m} value={m}>
                    {PAYMENT_LABELS[m]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {!isLocalMode && (method === "instapay" || method === "transfer") && (
            <p className="rounded-lg border border-warning/30 bg-warning/5 px-3 py-2 text-xs leading-6 text-muted-foreground">
              تنبيه: قاعدة البيانات السحابية الحالية تحفظ InstaPay والتحويل البنكي ضمن «بطاقة»؛ ستظل
              العملية غير نقدية لكن لن تظهر كوسيلة مستقلة في التقارير.
            </p>
          )}
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
          <Field label="ملاحظة (اختياري)">
            <Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              إلغاء
            </Button>
            <Button type="submit" loading={loading} disabled={amount === "" || !!err}>
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
