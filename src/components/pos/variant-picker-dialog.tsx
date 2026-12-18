import { Layers, PackageCheck } from "lucide-react";

import { Money } from "@/components/app/money";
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
import type { Product } from "@/lib/catalog";
import { formatNumber } from "@/lib/format";
import type { ProductVariant } from "@/lib/product-variants";

interface VariantPickerDialogProps {
  product: Product;
  variants: ProductVariant[];
  onSelect: (variant: ProductVariant) => void;
  onClose: () => void;
}

export function VariantPickerDialog({
  product,
  variants,
  onSelect,
  onClose,
}: VariantPickerDialogProps) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md p-0 overflow-hidden gap-0">
        <DialogHeader className="border-b border-border bg-surface-subtle/50 px-5 py-4 text-start">
          <DialogTitle className="flex items-center gap-2 text-base font-extrabold">
            <span className="flex size-8 items-center justify-center rounded-xl bg-blue-500/15 text-blue-600 dark:text-blue-400">
              <Layers className="size-4" />
            </span>
            <span className="truncate">{product.name}</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            اختر النوع أو المقاس المطلوب لإضافته مباشرة إلى السلة
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[55dvh] overflow-y-auto divide-y divide-border/70">
          {variants.map((v) => {
            const outOfStock = v.stock <= 0;
            return (
              <button
                key={v.id}
                type="button"
                disabled={outOfStock}
                onClick={() => onSelect(v)}
                className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-start transition-colors hover:bg-blue-500/10 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-bold text-foreground">{v.label}</span>
                    {v.barcode && (
                      <span dir="ltr" className="text-[10px] font-medium text-muted-foreground">
                        #{v.barcode}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                    <PackageCheck className="size-3.5" />
                    {outOfStock ? (
                      <Badge variant="danger" className="text-[10px] px-1.5 py-0">
                        نفذت الكمية
                      </Badge>
                    ) : (
                      <span>
                        المتاح:{" "}
                        <strong className="text-foreground num">{formatNumber(v.stock)}</strong>{" "}
                        {product.unit}
                      </span>
                    )}
                  </div>
                </div>
                <div className="shrink-0 text-end">
                  <span className="text-base font-extrabold num text-primary">
                    <Money value={v.price} />
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        <DialogFooter className="border-t border-border bg-surface px-5 py-3">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            إغلاق
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
