import { Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  DEFAULT_MACHINE_TIERS,
  DEFAULT_WALLET_TIERS,
  getMachineTiers,
  getWalletTiers,
  saveMachineTiersDurable,
  saveWalletTiersDurable,
  type CommissionTier,
} from "@/lib/treasury";

interface TierTableProps {
  title: string;
  description: string;
  tiers: CommissionTier[];
  disabled: boolean;
  onChange: (next: CommissionTier[]) => void;
  onSave: () => void;
  onReset: () => void;
}

function TierTableCard({
  title,
  description,
  tiers,
  disabled,
  onChange,
  onSave,
  onReset,
}: TierTableProps) {
  const updateRow = (id: string, field: keyof Omit<CommissionTier, "id">, val: string) => {
    const num = Math.max(0, Number(val) || 0);
    onChange(tiers.map((t) => (t.id === id ? { ...t, [field]: num } : t)));
  };

  const addRow = () => {
    const last = tiers[tiers.length - 1];
    const start = last ? last.maxAmount + 1 : 1;
    onChange([
      ...tiers,
      {
        id: `tier-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        minAmount: start,
        maxAmount: start + 500,
        fee: last ? last.fee + 5 : 5,
      },
    ]);
  };

  const removeRow = (id: string) => {
    if (tiers.length <= 1) {
      toast.error("يجب بقاء شريحة واحدة على الأقل");
      return;
    }
    onChange(tiers.filter((t) => t.id !== id));
  };

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div>
          <CardTitle className="text-base">{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
        {!disabled && (
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={onReset} className="gap-1.5">
              <RotateCcw className="size-3.5" />
              الافتراضي
            </Button>
            <Button type="button" size="sm" onClick={onSave} className="gap-1.5">
              <Save className="size-3.5" />
              حفظ الشرائح
            </Button>
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-2.5">
        <div className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2 px-1 text-[11px] font-bold text-muted-foreground">
          <span>من مبلغ (ج.م)</span>
          <span>إلى مبلغ (ج.م)</span>
          <span>العمولة / الضريبة (ج.م)</span>
          <span className="w-8" />
        </div>
        {tiers.map((row) => (
          <div key={row.id} className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2 items-center">
            <Input
              type="number"
              min="0"
              disabled={disabled}
              value={row.minAmount}
              onChange={(e) => updateRow(row.id, "minAmount", e.target.value)}
            />
            <Input
              type="number"
              min="0"
              disabled={disabled}
              value={row.maxAmount}
              onChange={(e) => updateRow(row.id, "maxAmount", e.target.value)}
            />
            <Input
              type="number"
              min="0"
              step="0.5"
              disabled={disabled}
              value={row.fee}
              onChange={(e) => updateRow(row.id, "fee", e.target.value)}
            />
            <Button
              type="button"
              size="icon"
              variant="ghost"
              disabled={disabled}
              onClick={() => removeRow(row.id)}
              className="size-8 text-destructive hover:bg-destructive/10"
              title="حذف الشريحة"
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        ))}
        {!disabled && (
          <Button type="button" size="sm" variant="secondary" onClick={addRow} className="gap-1.5 mt-2">
            <Plus className="size-3.5" />
            إضافة شريحة جديدة
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

export function CommissionTiersTab({ isAdmin }: { isAdmin: boolean }) {
  const [walletTiers, setWalletTiers] = useState<CommissionTier[]>(() => getWalletTiers());
  const [machineTiers, setMachineTiers] = useState<CommissionTier[]>(() => getMachineTiers());

  return (
    <div className="space-y-6">
      {!isAdmin && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
          تعديل شرائح العمولات والضرائب متاح لحساب المالك فقط.
        </div>
      )}
      <TierTableCard
        title="شرائح عمولة تحويلات المحافظ الإلكترونية"
        description="تُطبّق تلقائياً عند تنفيذ سحب نقدي أو تحويل/إيداع (فودافون كاش / انستا باي) من نقطة البيع."
        tiers={walletTiers}
        disabled={!isAdmin}
        onChange={setWalletTiers}
        onSave={() => {
          void saveWalletTiersDurable(walletTiers)
            .then(() => toast.success("تم حفظ شرائح عمولة المحافظ على القرص"))
            .catch((error) => toast.error(error instanceof Error ? error.message : "تعذر حفظ شرائح المحافظ."));
        }}
        onReset={() => {
          setWalletTiers(DEFAULT_WALLET_TIERS);
          void saveWalletTiersDurable(DEFAULT_WALLET_TIERS)
            .then(() => toast.success("تمت استعادة الشرائح الافتراضية للمحافظ"))
            .catch((error) => {
              setWalletTiers(getWalletTiers());
              toast.error(error instanceof Error ? error.message : "تعذر استعادة شرائح المحافظ.");
            });
        }}
      />
      <TierTableCard
        title="شرائح عمولة وضرائب المكنة (فوري / أمان / شحن)"
        description="تُطبّق تلقائياً عند تنفيذ معاملات المكنة وتُضاف للدرج النقدي كربح صافي."
        tiers={machineTiers}
        disabled={!isAdmin}
        onChange={setMachineTiers}
        onSave={() => {
          void saveMachineTiersDurable(machineTiers)
            .then(() => toast.success("تم حفظ شرائح عمولة المكنة على القرص"))
            .catch((error) => toast.error(error instanceof Error ? error.message : "تعذر حفظ شرائح المكنة."));
        }}
        onReset={() => {
          setMachineTiers(DEFAULT_MACHINE_TIERS);
          void saveMachineTiersDurable(DEFAULT_MACHINE_TIERS)
            .then(() => toast.success("تمت استعادة الشرائح الافتراضية للمكنة"))
            .catch((error) => {
              setMachineTiers(getMachineTiers());
              toast.error(error instanceof Error ? error.message : "تعذر استعادة شرائح المكنة.");
            });
        }}
      />
    </div>
  );
}
