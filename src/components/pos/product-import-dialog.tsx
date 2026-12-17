import { saveExportedFile } from "@/lib/desktop-bridge";
import { AlertTriangle, Download, FileJson, Layers, RefreshCw, Upload } from "lucide-react";
import { useRef, useState } from "react";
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
import type { Category, Product } from "@/lib/catalog";
import { formatNumber } from "@/lib/format";
import {
  analyzeProductImport,
  applyProductImport,
  parseProductsJsonText,
  SAMPLE_PRODUCTS_JSON,
  type ProductImportAnalysis,
} from "@/lib/product-import";

interface ProductImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingProducts: Product[];
  categories: Category[];
  createCategory: (name: string) => Category;
  onCommit: (
    nextProducts: Product[],
    summary: {
      mode: "merge" | "replace";
      addedCount: number;
      mergedCount: number;
      createdCategoriesCount: number;
    },
  ) => void;
}

export function ProductImportDialog({
  open,
  onOpenChange,
  existingProducts,
  categories,
  createCategory,
  onCommit,
}: ProductImportDialogProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<ProductImportAnalysis | null>(null);

  const resetState = () => {
    setDragging(false);
    setFileName(null);
    setError(null);
    setAnalysis(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) resetState();
    onOpenChange(nextOpen);
  };

  const processFile = async (file: File) => {
    setError(null);
    setFileName(file.name);
    try {
      const text = await file.text();
      const parsed = parseProductsJsonText(text);
      if (parsed.error) {
        setAnalysis(null);
        setError(parsed.error);
        return;
      }
      const nextAnalysis = analyzeProductImport(
        parsed.items,
        existingProducts,
        parsed.skippedCount,
      );
      setAnalysis(nextAnalysis);
    } catch {
      setAnalysis(null);
      setError("تعذر قراءة الملف. تأكد أنه ملف JSON نصي بترميز UTF-8.");
    }
  };

  const handleDownloadSample = () => {
    void saveExportedFile(
      "sample-products.json",
      JSON.stringify(SAMPLE_PRODUCTS_JSON, null, 2),
      "application/json;charset=utf-8;",
      false,
    ).then((res) => {
      if (res.mode === "desktop") {
        toast.success("تم حفظ نموذج ملف المنتجات (sample-products.json)", {
          description: res.filePath,
        });
      } else {
        toast.success("تم تنزيل نموذج ملف المنتجات (sample-products.json)");
      }
    });
  };

  const handleApply = (mode: "merge" | "replace") => {
    if (!analysis) return;
    const result = applyProductImport(
      mode,
      analysis,
      existingProducts,
      categories,
      createCategory,
    );
    onCommit(result.nextProducts, {
      mode,
      addedCount: result.addedCount,
      mergedCount: result.mergedCount,
      createdCategoriesCount: result.createdCategoriesCount,
    });
    handleClose(false);
  };

  const hasExisting = existingProducts.length > 0;
  const hasDuplicates = (analysis?.matchedItems.length ?? 0) > 0;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileJson className="size-5 text-primary" />
            استيراد منتجات من ملف JSON
          </DialogTitle>
          <DialogDescription>
            ارمِ أي ملف JSON للمنتجات (سواء عملته يدوي أو صدّرته). البرنامج هيكتشف الأصناف
            المتكررة تلقائي بالاسم أو الباركود ويخيرك بين جمع الكميات أو استبدال الكل.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void processFile(file);
            }}
            onClick={() => inputRef.current?.click()}
            className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
              dragging
                ? "border-primary bg-primary/10"
                : "border-border bg-surface-subtle/50 hover:border-primary/60 hover:bg-surface-subtle"
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void processFile(file);
              }}
            />
            <Upload className="size-7 text-primary" />
            <p className="text-sm font-bold text-foreground">
              {fileName ? `الملف المختار: ${fileName}` : "اسحب ملف JSON وارميه هنا"}
            </p>
            <p className="text-xs text-muted-foreground">
              أو اضغط لاختيار ملف من جهازك · يدعم الحقول العربية والإنجليزية
            </p>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-muted-foreground">
              مش متأكد من شكل الملف؟ نزّل نموذج جاهز وعدّل عليه.
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={handleDownloadSample}
            >
              <Download className="size-3.5" />
              تنزيل نموذج JSON
            </Button>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {analysis && (
            <div className="space-y-3 rounded-xl border border-border bg-surface-subtle/40 p-3.5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge variant="secondary" className="gap-1">
                  في الملف: {formatNumber(analysis.totalParsed)}
                </Badge>
                <Badge className="gap-1 bg-emerald-600/15 text-emerald-700 hover:bg-emerald-600/20 dark:text-emerald-300">
                  منتجات جديدة: {formatNumber(analysis.newItems.length)}
                </Badge>
                {hasDuplicates && (
                  <Badge className="gap-1 bg-amber-500/15 text-amber-700 hover:bg-amber-500/20 dark:text-amber-300">
                    موجودة مسبقاً: {formatNumber(analysis.matchedItems.length)}
                  </Badge>
                )}
                {analysis.skippedCount > 0 && (
                  <Badge variant="outline">
                    تم تجاهل صفوف فارغة: {formatNumber(analysis.skippedCount)}
                  </Badge>
                )}
              </div>

              {hasDuplicates && (
                <div className="space-y-1.5">
                  <p className="text-xs font-bold text-foreground">
                    المنتجات الموجودة بالفعل (عند الدمج سيتم جمع الكميات):
                  </p>
                  <div className="max-h-40 overflow-y-auto divide-y divide-border/70 rounded-lg border border-border bg-background/60">
                    {analysis.matchedItems.slice(0, 15).map((pair) => (
                      <div
                        key={pair.existing.id}
                        className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs"
                      >
                        <span className="truncate font-semibold text-foreground">
                          {pair.existing.name}
                        </span>
                        <span dir="ltr" className="shrink-0 text-muted-foreground">
                          {formatNumber(pair.existing.stock)} +{" "}
                          {formatNumber(pair.incoming.stock)} ={" "}
                          <strong className="text-foreground">
                            {formatNumber(pair.combinedStock)}
                          </strong>
                        </span>
                      </div>
                    ))}
                    {analysis.matchedItems.length > 15 && (
                      <div className="px-3 py-1.5 text-center text-[11px] text-muted-foreground">
                        و {formatNumber(analysis.matchedItems.length - 15)} منتجات أخرى مطابقة…
                      </div>
                    )}
                  </div>
                </div>
              )}

              <p className="text-[11px] text-muted-foreground">
                سيتم حفظ نسخة احتياطية تلقائية قبل الاستيراد بحيث يمكنك الضغط على «تراجع
                واستعادة» في أي وقت.
              </p>
            </div>
          )}
        </div>

        <DialogFooter className="flex-wrap gap-2 sm:justify-between">
          <Button type="button" variant="ghost" onClick={() => handleClose(false)}>
            إلغاء
          </Button>
          {analysis && (
            <div className="flex flex-wrap items-center gap-2">
              {hasExisting ? (
                <>
                  <Button
                    type="button"
                    variant="destructive"
                    className="gap-1.5"
                    onClick={() => handleApply("replace")}
                  >
                    <RefreshCw className="size-4" />
                    استبدال الكل ({formatNumber(analysis.allIncoming.length)})
                  </Button>
                  <Button
                    type="button"
                    className="gap-1.5"
                    onClick={() => handleApply("merge")}
                  >
                    <Layers className="size-4" />
                    {hasDuplicates ? "دمج وجمع الكميات" : "إضافة على الموجودة"}
                  </Button>
                </>
              ) : (
                <Button
                  type="button"
                  className="gap-1.5"
                  onClick={() => handleApply("replace")}
                >
                  <Upload className="size-4" />
                  إضافة {formatNumber(analysis.allIncoming.length)} منتج
                </Button>
              )}
            </div>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
