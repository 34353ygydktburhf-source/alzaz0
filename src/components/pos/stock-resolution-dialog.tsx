import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, CheckCircle2, PackagePlus, PauseCircle, Warehouse } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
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
import { supabase } from "@/integrations/supabase/client";
import type { Product } from "@/lib/catalog";
import { formatNumber } from "@/lib/format";
import { shouldUseSupabase } from "@/lib/runtime-mode";
import {
  addExternalSupply,
  transferWarehouseToDisplay,
  type CartStockIssue,
} from "@/lib/stock-locations";

interface StockResolutionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  issues: CartStockIssue[];
  products: Product[];
  onResolvedContinue: () => void;
  onAutoHoldInvoice: () => void;
}

export function StockResolutionDialog({
  open,
  onOpenChange,
  issues,
  products,
  onResolvedContinue,
  onAutoHoldInvoice,
}: StockResolutionDialogProps) {
  const qc = useQueryClient();
  const [qtyInputs, setQtyInputs] = useState<Record<string, string>>({});
  const [supplyTarget, setSupplyTarget] = useState<Record<string, "display" | "warehouse">>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const next: Record<string, string> = {};
    for (const issue of issues) {
      next[issue.productId] = String(
        issue.issueType === "needs_transfer"
          ? issue.shortFromDisplay
          : Math.max(1, issue.shortFromTotal),
      );
    }
    setQtyInputs(next);
  }, [open, issues]);

  const handleTransfer = (issue: CartStockIssue) => {
    const prod = products.find((p) => p.id === issue.productId);
    if (!prod) return;
    const qty = Number(qtyInputs[issue.productId] ?? issue.shortFromDisplay);
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.error("أدخل كمية صحيحة للتحويل");
      return;
    }
    const res = transferWarehouseToDisplay(prod, qty);
    if (res.transferred <= 0) {
      toast.error("لا توجد كمية كافية في المخزن للتحويل");
      return;
    }
    toast.success(`تم تحويل ${formatNumber(res.transferred)} ${issue.unit} من المخزن إلى العرض`);
    void qc.invalidateQueries({ queryKey: ["products"] });
  };

  const handleSupply = async (issue: CartStockIssue) => {
    const prod = products.find((p) => p.id === issue.productId);
    if (!prod) return;
    const qty = Number(qtyInputs[issue.productId] ?? issue.shortFromTotal);
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.error("أدخل كمية التوريد الجديدة");
      return;
    }
    const target = supplyTarget[issue.productId] ?? "display";
    setBusyId(issue.productId);
    try {
      if (shouldUseSupabase()) {
        const { error } = await supabase.from("inventory_movements").insert({
          product_id: prod.id,
          movement_type: "in",
          quantity: qty,
          reason:
            target === "display" ? "توريد سريع للعرض أثناء البيع" : "توريد سريع للمخزن أثناء البيع",
        });
        if (error) throw error;
      }
      addExternalSupply(prod, qty, target);
      toast.success(
        `تمت إضافة ${formatNumber(qty)} ${issue.unit} إلى ${target === "display" ? "العرض" : "المخزن"}`,
      );
      void qc.invalidateQueries({ queryKey: ["products"] });
      void qc.invalidateQueries({ queryKey: ["inventory-movements"] });
    } catch {
      toast.error("تعذر تسجيل التوريد الجديد");
    } finally {
      setBusyId(null);
    }
  };

  const allResolved = issues.length === 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Warehouse className="size-5 text-primary" />
            <span>توجيه المخزون قبل إتمام الفاتورة</span>
          </DialogTitle>
          <DialogDescription>
            لا يمكن إتمام أو طباعة الفاتورة لوجود أصناف غير كافية في العرض. حوّل من المخزن أو أضف
            توريداً جديداً.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 max-h-[55vh] overflow-y-auto py-1">
          {allResolved ? (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm font-bold text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="size-5 shrink-0" />
              <span>تم توفير الكميات المطلوبة في العرض. يمكنك الآن إتمام الفاتورة!</span>
            </div>
          ) : (
            issues.map((issue) => {
              const isTransfer = issue.issueType === "needs_transfer";
              const target = supplyTarget[issue.productId] ?? "display";
              return (
                <div
                  key={issue.productId}
                  className="rounded-xl border border-border bg-surface-subtle/50 p-3.5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-foreground">{issue.name}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        المطلوب:{" "}
                        <strong className="num text-foreground">
                          {formatNumber(issue.requestedQty)}
                        </strong>{" "}
                        · المعروض:{" "}
                        <strong className="num text-foreground">
                          {formatNumber(issue.displayStock)}
                        </strong>{" "}
                        · في المخزن:{" "}
                        <strong className="num text-primary">
                          {formatNumber(issue.warehouseStock)}
                        </strong>
                      </p>
                    </div>
                    <Badge
                      variant={isTransfer ? "secondary" : "destructive"}
                      className="text-[11px]"
                    >
                      {isTransfer
                        ? "متاح في المخزن — غير متاح في العرض"
                        : "نافذ / يتطلب توريد جديد"}
                    </Badge>
                  </div>

                  {isTransfer ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        type="number"
                        min="0.01"
                        step="1"
                        className="w-28 h-9"
                        value={qtyInputs[issue.productId] ?? ""}
                        onChange={(e) =>
                          setQtyInputs((prev) => ({ ...prev, [issue.productId]: e.target.value }))
                        }
                      />
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handleTransfer(issue)}
                        className="gap-1.5"
                      >
                        <ArrowLeftRight className="size-3.5" />
                        <span>تحويل من المخزن للعرض</span>
                      </Button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        type="number"
                        min="0.01"
                        step="1"
                        className="w-24 h-9"
                        value={qtyInputs[issue.productId] ?? ""}
                        onChange={(e) =>
                          setQtyInputs((prev) => ({ ...prev, [issue.productId]: e.target.value }))
                        }
                      />
                      <div className="flex rounded-lg border border-border bg-surface p-0.5 text-xs">
                        <button
                          type="button"
                          onClick={() =>
                            setSupplyTarget((p) => ({ ...p, [issue.productId]: "display" }))
                          }
                          className={`rounded-md px-2.5 py-1 font-semibold transition ${
                            target === "display"
                              ? "bg-primary text-primary-foreground"
                              : "text-muted-foreground"
                          }`}
                        >
                          للعرض
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSupplyTarget((p) => ({ ...p, [issue.productId]: "warehouse" }))
                          }
                          className={`rounded-md px-2.5 py-1 font-semibold transition ${
                            target === "warehouse"
                              ? "bg-primary text-primary-foreground"
                              : "text-muted-foreground"
                          }`}
                        >
                          للمخزن
                        </button>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        disabled={busyId === issue.productId}
                        onClick={() => void handleSupply(issue)}
                        className="gap-1.5"
                      >
                        <PackagePlus className="size-3.5" />
                        <span>إضافة توريد جديد</span>
                      </Button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          {!allResolved && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                onAutoHoldInvoice();
                onOpenChange(false);
              }}
              className="gap-1.5"
            >
              <PauseCircle className="size-4" />
              <span>تعليق الفاتورة لحين التوريد</span>
            </Button>
          )}
          <div className="flex gap-2 ms-auto">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              إغلاق
            </Button>
            {allResolved && (
              <Button
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  onResolvedContinue();
                }}
              >
                متابعة إتمام الفاتورة
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
