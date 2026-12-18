import { shortUnit } from "@/lib/format";
import { addStockBatch, deleteStockBatch, getProductBatchesLIFO } from "@/lib/stock-batches";
import { DamagedGoodsTab } from "@/components/inventory/damaged-goods-tab";
import { saveExportedFile } from "@/lib/desktop-bridge";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowLeftRight,
  Boxes,
  Download,
  FileSpreadsheet,
  PackageX,
  Printer,
  SlidersHorizontal,
  Trash2,
  Undo2,
  Wallet,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { useRegisterAiContext } from "@/components/ai/liv-ai-context";
import { livEntityProps } from "@/lib/ai/lens";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { EmptyState } from "@/components/app/empty-state";
import { Field } from "@/components/app/field";
import { Money } from "@/components/app/money";
import { PageHeader } from "@/components/app/page-header";
import { SearchField } from "@/components/app/search-field";
import { StatCard } from "@/components/app/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { currentStaffQuery } from "@/hooks/use-current-staff";
import { supabase } from "@/integrations/supabase/client";
import {
  canManageCatalog,
  errorMessage,
  movementsQuery,
  productsQuery,
  type Movement,
  type Product,
} from "@/lib/catalog";
import { formatDateTime, formatNumber } from "@/lib/format";
import {
  getProductStockSplit,
  setProductStockSplit,
  STOCK_LOCATIONS_EVENT,
  transferWarehouseToDisplay,
} from "@/lib/stock-locations";
import { getStoredMockUser } from "@/lib/mock-auth";
import {
  addMockMovement,
  adjustMockStock,
  saveMockMovements,
  saveMockProducts,
} from "@/lib/mock-data";
import { resolveProductIcon } from "@/lib/product-icons";
import {
  clearSectionSnapshot,
  downloadJsonBackup,
  getSectionSnapshot,
  saveSectionSnapshot,
} from "@/lib/section-snapshots";
import { pageMeta } from "@/lib/seo";
import { movementLabel, stockStatus, stockStatusLabel, type MovementType } from "@/lib/stock";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/inventory")({
  head: () => ({ meta: pageMeta("المخزون", "متابعة الكميات وحركات المخزون والتنبيهات.") }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(productsQuery),
      context.queryClient.ensureQueryData(movementsQuery),
      context.queryClient.ensureQueryData(currentStaffQuery),
    ]),
  component: InventoryPage,
  errorComponent: ({ error }) => <ErrorBox error={error} />,
  notFoundComponent: () => <div className="p-6">غير موجود</div>,
});

function ErrorBox({ error }: { error: unknown }) {
  const router = useRouter();
  return (
    <div role="alert" className="p-6">
      <p className="mb-3 text-destructive">{errorMessage(error)}</p>
      <Button variant="secondary" onClick={() => router.invalidate()}>
        إعادة المحاولة
      </Button>
    </div>
  );
}

const statusVariant = { out: "danger", low: "warning", ok: "success" } as const;
const qty = (n: number) => formatNumber(n, Number.isInteger(n) ? 0 : 2);

interface InventorySnapshotData {
  products: Product[];
  movements: Movement[];
}

function InventoryPage() {
  const qc = useQueryClient();
  const { data: products } = useSuspenseQuery(productsQuery);
  useRegisterAiContext({ module: "inventory", pageTitle: "المخزون" });
  const { data: movements } = useSuspenseQuery(movementsQuery);
  const { data: staff } = useSuspenseQuery(currentStaffQuery);
  const canEdit = canManageCatalog(staff?.roles ?? []);

  const [search, setSearch] = useState("");
  const [onlyAlerts, setOnlyAlerts] = useState(false);
  const [moveSearch, setMoveSearch] = useState("");
  const [moveTypeFilter, setMoveTypeFilter] = useState<"all" | MovementType>("all");
  const [target, setTarget] = useState<Product | null>(null);
  const [splitTarget, setSplitTarget] = useState<Product | null>(null);
  const [, setSplitTick] = useState(0);

  useEffect(() => {
    const onUpdate = () => setSplitTick((t) => t + 1);
    window.addEventListener(STOCK_LOCATIONS_EVENT, onUpdate);
    return () => window.removeEventListener(STOCK_LOCATIONS_EVENT, onUpdate);
  }, []);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [snapshotTick, setSnapshotTick] = useState(0);

  const names = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const low = products.filter((p) => stockStatus(p.stock, p.min_stock) === "low").length;
  const out = products.filter((p) => stockStatus(p.stock, p.min_stock) === "out").length;
  const value = products.reduce((s, p) => s + Math.max(p.stock, 0) * p.cost, 0);

  const savedSnapshot = useMemo(
    () => getSectionSnapshot<InventorySnapshotData>("inventory"),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [snapshotTick],
  );

  const rows = products.filter((p) => {
    const q = search.trim().toLowerCase();
    const m = !q || p.name.toLowerCase().includes(q) || (p.barcode ?? "").toLowerCase().includes(q);
    return m && (!onlyAlerts || stockStatus(p.stock, p.min_stock) !== "ok");
  });

  const filteredMovements = useMemo(() => {
    const q = moveSearch.trim().toLowerCase();
    return movements.filter((m) => {
      const prodName = names.get(m.product_id)?.name ?? "";
      const matchesQ =
        !q || prodName.toLowerCase().includes(q) || (m.reason ?? "").toLowerCase().includes(q);
      const matchesType = moveTypeFilter === "all" || m.movement_type === moveTypeFilter;
      return matchesQ && matchesType;
    });
  }, [movements, names, moveSearch, moveTypeFilter]);

  const handleResetInventory = async () => {
    saveSectionSnapshot("inventory", "تصفير أرصدة وحركات المخزون", { products, movements });
    setSnapshotTick((t) => t + 1);

    if (getStoredMockUser()) {
      const zeroed = products.map((p) => ({ ...p, stock: 0 }));
      saveMockProducts(zeroed);
      saveMockMovements([]);
      void qc.invalidateQueries({ queryKey: ["products"] });
      void qc.invalidateQueries({ queryKey: ["inventory-movements"] });
      toast.success("تم تصفير أرصدة وحركات المخزون مع الاحتفاظ بنسخة احتياطية للاستعادة");
    } else {
      for (const p of products.filter((x) => x.stock > 0)) {
        await supabase.from("inventory_movements").insert({
          product_id: p.id,
          movement_type: "adjust",
          quantity: 0,
          reason: "تصفير جرد المخزون",
        });
      }
      void qc.invalidateQueries({ queryKey: ["products"] });
      void qc.invalidateQueries({ queryKey: ["inventory-movements"] });
      toast.success("تم تصفير أرصدة المخزون مع حفظ نسخة احتياطية");
    }
    setResetConfirmOpen(false);
  };

  const handleUndoInventory = async () => {
    const snap = getSectionSnapshot<InventorySnapshotData>("inventory");
    if (!snap) return;

    if (getStoredMockUser()) {
      saveMockProducts(snap.data.products);
      saveMockMovements(snap.data.movements);
      clearSectionSnapshot("inventory");
      setSnapshotTick((t) => t + 1);
      void qc.invalidateQueries({ queryKey: ["products"] });
      void qc.invalidateQueries({ queryKey: ["inventory-movements"] });
      toast.success("تم التراجع واستعادة أرصدة وحركات المخزون السابقة بنجاح");
    } else {
      for (const p of snap.data.products) {
        await supabase.from("inventory_movements").insert({
          product_id: p.id,
          movement_type: "adjust",
          quantity: p.stock,
          reason: "استعادة نسخة احتياطية للمخزون",
        });
      }
      clearSectionSnapshot("inventory");
      setSnapshotTick((t) => t + 1);
      void qc.invalidateQueries({ queryKey: ["products"] });
      void qc.invalidateQueries({ queryKey: ["inventory-movements"] });
      toast.success("تم التراجع واستعادة أرصدة المخزون السابقة");
    }
  };

  const handleExportCsv = () => {
    const csvRows: string[][] = [
      ["المنتج", "الكمية الحالية", "الوحدة", "حد التنبيه", "القيمة بالتكلفة", "الحالة"],
      ...rows.map((p) => [
        p.name,
        String(p.stock),
        p.unit,
        String(p.min_stock),
        String(Math.max(p.stock, 0) * p.cost),
        stockStatusLabel[stockStatus(p.stock, p.min_stock)],
      ]),
    ];
    const csv =
      "\uFEFF" +
      csvRows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n");
    const fileName = "جرد-المخزون.csv";
    void saveExportedFile(fileName, csv, "text/csv;charset=utf-8;", true).then((res) => {
      if (res.mode === "desktop") {
        toast.success(`تم حفظ ${fileName} وفتح المجلد`, {
          description: res.filePath,
          action: {
            label: "فتح المجلد",
            onClick: () => void window.livDesktop?.openBackupDir?.(),
          },
        });
      } else {
        toast.success(`تم تنزيل الملف في مجلد التنزيلات: ${fileName}`);
      }
    });
  };

  const handlePrintShortageSheet = () => {
    const shortages = products
      .filter((p) => p.is_active && stockStatus(p.stock, p.min_stock) !== "ok")
      .sort((a, b) => a.stock - b.stock);

    if (shortages.length === 0) {
      toast.info("لا توجد نواقص حالياً في المخزون — كل الأصناف متوفرة بكمية آمنة");
      return;
    }

    const win = window.open("", "_blank", "width=900,height=700");
    if (!win) {
      toast.error("يرجى السماح بالنوافذ المنبثقة للطباعة");
      return;
    }

    const todayStr = new Date().toLocaleDateString("ar-EG", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    });

    const rowsHtml = shortages
      .map((p, idx) => {
        const suggested = Math.max(5, p.min_stock * 2 - Math.max(0, p.stock));
        const stLabel = p.stock <= 0 ? "نفد تماماً" : "منخفض";
        return `
          <tr>
            <td style="text-align:center;font-weight:bold;">${idx + 1}</td>
            <td style="font-weight:bold;">${p.name}</td>
            <td style="font-family:monospace;text-align:center;">${p.barcode || "—"}</td>
            <td style="text-align:center;font-weight:bold;color:${p.stock <= 0 ? "#dc2626" : "#d97706"};">${qty(p.stock)} ${p.unit}</td>
            <td style="text-align:center;">${qty(p.min_stock)}</td>
            <td style="text-align:center;">${stLabel}</td>
            <td style="text-align:center;font-weight:bold;">${suggested} ${p.unit}</td>
            <td style="text-align:center;">${formatNumber(p.cost)} ج.م</td>
            <td style="min-width:120px;"></td>
          </tr>
        `;
      })
      .join("");

    win.document.write(`
      <!DOCTYPE html>
      <html lang="ar" dir="rtl">
      <head>
        <meta charset="UTF-8" />
        <title>ورقة النواقص وطلبات الموردين</title>
        <style>
          body { font-family: system-ui, -apple-system, 'Segoe UI', Tahoma, sans-serif; padding: 24px; color: #111; }
          .header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #111; padding-bottom: 12px; margin-bottom: 18px; }
          h1 { margin: 0 0 4px 0; font-size: 20px; }
          p { margin: 0; font-size: 12px; color: #555; }
          table { width: 100%; border-collapse: collapse; font-size: 12px; }
          th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: right; }
          th { background: #f1f5f9; font-weight: bold; font-size: 11px; }
          tr:nth-child(even) { background: #f8fafc; }
          .footer { margin-top: 24px; display: flex; justify-content: space-between; font-size: 12px; color: #444; border-top: 1px dashed #94a3b8; padding-top: 12px; }
          @media print { body { padding: 0; } }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <h1>ورقة النواقص وطلبات الموردين</h1>
            <p>LIV Cashier · كشف منظم للبضاعة المطلوب توريدها</p>
          </div>
          <div style="text-align:left;">
            <p><strong>التاريخ:</strong> ${todayStr}</p>
            <p><strong>عدد الأصناف الناقصة:</strong> ${shortages.length} صنف</p>
          </div>
        </div>
        <table>
          <thead>
            <tr>
              <th style="text-align:center;">#</th>
              <th>اسم الصنف</th>
              <th style="text-align:center;">الباركود</th>
              <th style="text-align:center;">الرصيد الحالي</th>
              <th style="text-align:center;">حد التنبيه</th>
              <th style="text-align:center;">الحالة</th>
              <th style="text-align:center;">المقترح طلبه</th>
              <th style="text-align:center;">التكلفة السابقة</th>
              <th>الكمية الفعلية / سعر المورد</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
        <div class="footer">
          <span>ملاحظات المورد: ....................................................................................</span>
          <span>توقيع المستلم: ..............................</span>
        </div>
        <script>
          window.onload = function() { window.print(); };
        </script>
      </body>
      </html>
    `);
    win.document.close();
  };

  return (
    <div className="page-container space-y-5">
      <PageHeader
        title="المخزون"
        description="الكميات الحالية وحركات الإدخال والصرف والجرد"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {/* Section Undo Button */}
            {canEdit && savedSnapshot && (
              <Button
                variant="secondary"
                size="sm"
                onClick={handleUndoInventory}
                className="gap-1.5 font-bold bg-warning/15 text-warning hover:bg-warning/25 border border-warning/30"
                title={`تراجع واستعادة (${savedSnapshot.label})`}
              >
                <Undo2 className="size-3.5" />
                <span>تراجع واستعادة</span>
              </Button>
            )}

            {/* Section Reset Button */}
            {canEdit && products.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setResetConfirmOpen(true)}
                className="gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive font-semibold"
                title="تصفير أرصدة وحركات المخزون مع حفظ نسخة احتياطية"
              >
                <Trash2 className="size-3.5" />
                <span>تصفير المخزون</span>
              </Button>
            )}

            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                downloadJsonBackup("backup-inventory.json", { products, movements });
                toast.success("تم تنزيل نسخة احتياطية من المخزون والحركات");
              }}
              title="تنزيل نسخة احتياطية JSON"
              className="gap-1.5 text-muted-foreground hover:text-foreground"
            >
              <Download className="size-3.5" />
            </Button>

            {/* Printable Shortage Sheet Button */}
            <Button
              variant="default"
              size="sm"
              onClick={handlePrintShortageSheet}
              className="gap-1.5 font-bold"
              title="طباعة ورقة مجدولة بالنواقص لتسليمها للمورد"
            >
              <Printer className="size-4" />
              <span>طباعة ورقة النواقص</span>
            </Button>

            <Button
              variant="secondary"
              size="sm"
              onClick={handleExportCsv}
              className="gap-1.5 font-bold"
            >
              <FileSpreadsheet className="size-4 text-success" />
              <span className="hidden sm:inline">تصدير الجرد</span>
            </Button>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="عدد الأصناف"
          value={<span className="num">{formatNumber(products.length)}</span>}
          icon={Boxes}
        />
        <StatCard
          label="مخزون منخفض"
          value={<span className="num">{formatNumber(low)}</span>}
          icon={AlertTriangle}
          tone="warning"
        />
        <StatCard
          label="نفد من المخزون"
          value={<span className="num">{formatNumber(out)}</span>}
          icon={PackageX}
          tone="danger"
        />
        <StatCard
          label="قيمة المخزون بالتكلفة"
          value={<Money value={value} />}
          icon={Wallet}
          tone="success"
        />
      </div>

      <Tabs defaultValue="stock">
        <TabsList>
          <TabsTrigger value="stock" className="font-bold text-xs">
            الكميات ({rows.length})
          </TabsTrigger>
          <TabsTrigger value="damaged" className="font-bold text-xs">
            الهوالك والتالف
          </TabsTrigger>
          <TabsTrigger value="moves" className="font-bold text-xs">
            آخر الحركات ({movements.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="stock" className="mt-4">
          <Card className="p-4">
            <div className="mb-4 flex flex-col gap-3 sm:flex-row">
              <SearchField
                value={search}
                onValueChange={setSearch}
                barcode
                placeholder="ابحث بالاسم أو الباركود…"
              />
              <Button
                variant={onlyAlerts ? "soft" : "secondary"}
                onClick={() => setOnlyAlerts((v) => !v)}
                className="gap-1.5 font-bold"
              >
                <AlertTriangle className="size-4" /> التنبيهات فقط
              </Button>
            </div>
            {rows.length === 0 ? (
              <EmptyState
                icon={Boxes}
                title={products.length ? "لا توجد نتائج" : "لا توجد منتجات"}
                description={products.length ? undefined : "أضف المنتجات من شاشة المنتجات أولاً"}
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>المنتج</TableHead>
                    <TableHead>المعروض</TableHead>
                    <TableHead>في المخزن</TableHead>
                    <TableHead>الإجمالي</TableHead>
                    <TableHead>حد التنبيه</TableHead>
                    <TableHead>القيمة</TableHead>
                    <TableHead>الحالة</TableHead>
                    {canEdit && <TableHead />}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((p) => {
                    const split = getProductStockSplit(p);
                    const s = stockStatus(split.totalStock, p.min_stock);
                    const iconMeta = resolveProductIcon(p.name, p.id);
                    return (
                      <TableRow key={p.id} {...livEntityProps("stock-quantity", p.id)}>
                        <TableCell className="font-semibold">
                          <div className="flex items-center gap-2.5">
                            <div
                              className={cn(
                                "flex size-9 items-center justify-center rounded-xl border shrink-0",
                                iconMeta.bgClass,
                              )}
                            >
                              {iconMeta.render("size-6")}
                            </div>
                            <span className="font-bold text-foreground">{p.name}</span>
                          </div>
                        </TableCell>
                        <TableCell className="num font-bold text-foreground">
                          {qty(split.displayStock)} {shortUnit(p.unit)}
                        </TableCell>
                        <TableCell className="num font-bold text-primary">
                          {qty(split.warehouseStock)} {shortUnit(p.unit)}
                        </TableCell>
                        <TableCell className="num font-black text-foreground">
                          {qty(split.totalStock)} {shortUnit(p.unit)}
                        </TableCell>
                        <TableCell className="num text-muted-foreground font-semibold">
                          {qty(p.min_stock)}
                        </TableCell>
                        <TableCell className="font-bold text-primary">
                          <Money value={Math.max(split.totalStock, 0) * p.cost} />
                        </TableCell>
                        <TableCell>
                          <Badge variant={statusVariant[s]}>{stockStatusLabel[s]}</Badge>
                        </TableCell>
                        {canEdit && (
                          <TableCell>
                            <div className="flex items-center gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setSplitTarget(p)}
                                className="gap-1 font-bold"
                              >
                                <ArrowLeftRight className="size-3.5" /> عرض / مخزن
                              </Button>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => setTarget(p)}
                                className="gap-1.5 font-bold"
                              >
                                <SlidersHorizontal className="size-3.5" /> حركة / جرد
                              </Button>
                            </div>
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="moves" className="mt-4">
          <Card className="p-4 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <SearchField
                value={moveSearch}
                onValueChange={setMoveSearch}
                placeholder="ابحث باسم المنتج أو سبب الحركة…"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: "all", label: "الكل" },
                    { id: "in", label: "توريد (+)" },
                    { id: "out", label: "صرف (−)" },
                    { id: "adjust", label: "جرد (=)" },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setMoveTypeFilter(t.id)}
                    className={cn(
                      "rounded-full px-3 py-1 text-[11px] font-bold border transition-all",
                      moveTypeFilter === t.id
                        ? "bg-primary text-primary-foreground border-primary shadow-2xs"
                        : "bg-surface-subtle text-muted-foreground border-border hover:text-foreground",
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredMovements.length === 0 ? (
              <EmptyState
                icon={SlidersHorizontal}
                title="لا توجد حركات مطابقة"
                description="سجل أي حركة توريد أو صرف أو جرد لتظهر هنا فوراً"
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>التاريخ</TableHead>
                    <TableHead>المنتج</TableHead>
                    <TableHead>النوع</TableHead>
                    <TableHead>الكمية</TableHead>
                    <TableHead>السبب / ملاحظات</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredMovements.map((m) => {
                    const prod = names.get(m.product_id);
                    const iconMeta = resolveProductIcon(prod?.name ?? "منتج", m.product_id);
                    return (
                      <TableRow key={m.id}>
                        <TableCell className="num text-xs text-muted-foreground">
                          {formatDateTime(m.created_at)}
                        </TableCell>
                        <TableCell className="font-semibold">
                          <div className="flex items-center gap-2">
                            <div
                              className={cn(
                                "flex size-7 items-center justify-center rounded-lg border shrink-0",
                                iconMeta.bgClass,
                              )}
                            >
                              {iconMeta.render("size-4.5")}
                            </div>
                            <span>{prod?.name ?? "—"}</span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              m.movement_type === "in"
                                ? "success"
                                : m.movement_type === "out"
                                  ? "danger"
                                  : "info"
                            }
                          >
                            {movementLabel[m.movement_type]}
                          </Badge>
                        </TableCell>
                        <TableCell
                          className={cn(
                            "num font-black",
                            m.movement_type === "in"
                              ? "text-success"
                              : m.movement_type === "out"
                                ? "text-destructive"
                                : "text-primary",
                          )}
                        >
                          {m.movement_type === "adjust"
                            ? "= "
                            : m.movement_type === "in"
                              ? "+"
                              : "−"}
                          {qty(m.quantity)}
                        </TableCell>
                        <TableCell className="text-foreground/80 font-medium">
                          {m.reason || "—"}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </Card>
        </TabsContent>
        <TabsContent value="damaged" className="mt-4">
          <DamagedGoodsTab products={products} />
        </TabsContent>
      </Tabs>

      {target && (
        <MovementDialog
          product={target}
          allProducts={products}
          allMovements={movements}
          onSnapshotSaved={() => setSnapshotTick((t) => t + 1)}
          onClose={() => setTarget(null)}
        />
      )}
      {splitTarget && (
        <StockSplitDialog product={splitTarget} onClose={() => setSplitTarget(null)} />
      )}

      <ConfirmDialog
        open={resetConfirmOpen}
        onOpenChange={setResetConfirmOpen}
        title="تصفير أرصدة وحركات المخزون؟"
        description="سيتم حفظ نسخة احتياطية كاملة من أرصدة المخزون وحركاته الحالية أولاً، ثم تصفير الكميات إلى 0 لبدء جرد جديد. يمكنك التراجع في أي وقت."
        confirmLabel="نعم، صفّر المخزون"
        tone="danger"
        onConfirm={handleResetInventory}
      />
    </div>
  );
}

function MovementDialog({
  product,
  allProducts,
  allMovements,
  onSnapshotSaved,
  onClose,
}: {
  product: Product;
  allProducts: Product[];
  allMovements: Movement[];
  onSnapshotSaved: () => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [type, setType] = useState<MovementType>("in");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");

  const n = Number(quantity);
  const exceedsStock = type === "out" && !Number.isNaN(n) && n > product.stock;

  const save = useMutation({
    mutationFn: async () => {
      if (quantity === "" || Number.isNaN(n) || n < 0 || (type !== "adjust" && n === 0)) {
        throw new Error("أدخل كمية صحيحة");
      }
      if (exceedsStock) {
        throw new Error(
          `لا يمكن صرف كمية أكبر من الرصيد المتاح (${qty(product.stock)} ${product.unit})`,
        );
      }

      saveSectionSnapshot("inventory", `حركة على "${product.name}"`, {
        products: allProducts,
        movements: allMovements,
      });
      onSnapshotSaved();

      if (getStoredMockUser()) {
        const delta = type === "in" ? n : type === "out" ? -n : n - product.stock;
        adjustMockStock(product.id, delta);
        addMockMovement({
          product_id: product.id,
          movement_type: type,
          quantity: n,
          reason: reason.trim(),
        });
        return;
      }
      const { error } = await supabase.from("inventory_movements").insert({
        product_id: product.id,
        movement_type: type,
        quantity: n,
        reason: reason.trim(),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("تم تسجيل الحركة بنجاح");
      void qc.invalidateQueries({ queryKey: ["products"] });
      void qc.invalidateQueries({ queryKey: ["inventory-movements"] });
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>حركة مخزون — {product.name}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          الكمية الحالية:{" "}
          <span className="num font-bold text-foreground">
            {qty(product.stock)} {product.unit}
          </span>
        </p>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Field label="نوع الحركة">
            <Select value={type} onValueChange={(v) => setType(v as MovementType)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(movementLabel) as MovementType[]).map((k) => (
                  <SelectItem key={k} value={k}>
                    {movementLabel[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label={type === "adjust" ? "الكمية الفعلية بعد الجرد" : "الكمية"}>
            <Input
              type="number"
              min="0"
              step="any"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              aria-invalid={exceedsStock}
              autoFocus
            />
          </Field>
          {exceedsStock && (
            <p role="alert" className="text-xs font-bold text-destructive">
              الكمية المطلوب صرفها أكبر من المتاح بالمخزون ({qty(product.stock)} {product.unit})
            </p>
          )}
          <Field label="السبب / ملاحظات">
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="مثال: توريد من المورد، تالف…"
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              إلغاء
            </Button>
            <Button type="submit" loading={save.isPending} disabled={exceedsStock}>
              تسجيل
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function StockSplitDialog({ product, onClose }: { product: Product; onClose: () => void }) {
  const qc = useQueryClient();
  const initial = getProductStockSplit(product);
  const [displayQty, setDisplayQty] = useState(String(initial.displayStock));
  const [warehouseQty, setWarehouseQty] = useState(String(initial.warehouseStock));
  const [transferAmt, setTransferAmt] = useState("1");
  const [batchQty, setBatchQty] = useState("");
  const [batchSellPrice, setBatchSellPrice] = useState(String(product.price ?? 0));
  const [batchCostPrice, setBatchCostPrice] = useState(String(product.cost ?? 0));
  const [batchLabel, setBatchLabel] = useState("");
  const [batchTick, setBatchTick] = useState(0);
  const batches = getProductBatchesLIFO(product.id);
  void batchTick;

  const handleAddBatch = () => {
    const q = Number(batchQty);
    const sp = Number(batchSellPrice);
    const cp = Number(batchCostPrice);
    if (!Number.isFinite(q) || q <= 0) {
      toast.error("أدخل كمية صحيحة للدفعة الجديدة");
      return;
    }
    if (!Number.isFinite(sp) || sp < 0 || !Number.isFinite(cp) || cp < 0) {
      toast.error("أدخل سعر بيع وتكلفة صحيحين");
      return;
    }
    const curD = Number(displayQty) || 0;
    const curW = Number(warehouseQty) || 0;
    const nextW = curW + q;
    addStockBatch({
      productId: product.id,
      quantity: q,
      sellPrice: sp,
      costPrice: cp,
      label: batchLabel,
    });
    setProductStockSplit(product.id, { displayStock: curD, warehouseStock: nextW });
    setWarehouseQty(String(nextW));
    setBatchQty("");
    setBatchLabel("");
    setBatchTick((t) => t + 1);
    toast.success(`تمت إضافة دفعة جديدة (${q} ${product.unit}) بسعر بيع ${sp}`);
    void qc.invalidateQueries({ queryKey: ["products"] });
  };

  const handleDeleteBatch = (batchId: string) => {
    const removed = deleteStockBatch(batchId);
    if (!removed) return;
    const curD = Number(displayQty) || 0;
    const curW = Number(warehouseQty) || 0;
    const nextW = Math.max(0, curW - removed.quantity);
    setProductStockSplit(product.id, { displayStock: curD, warehouseStock: nextW });
    setWarehouseQty(String(nextW));
    setBatchTick((t) => t + 1);
    toast.success(`تم حذف الدفعة "${removed.label}"`);
    void qc.invalidateQueries({ queryKey: ["products"] });
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const d = Number(displayQty);
    const w = Number(warehouseQty);
    if (!Number.isFinite(d) || d < 0 || !Number.isFinite(w) || w < 0) {
      toast.error("أدخل كميات صحيحة (0 أو أكبر)");
      return;
    }
    setProductStockSplit(product.id, { displayStock: d, warehouseStock: w });
    toast.success(`تم تحديث توزيع "${product.name}": عرض ${d} · مخزن ${w}`);
    void qc.invalidateQueries({ queryKey: ["products"] });
    onClose();
  };

  const handleQuickTransfer = () => {
    const amt = Number(transferAmt);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error("أدخل كمية صحيحة للتحويل");
      return;
    }
    const res = transferWarehouseToDisplay(product, amt);
    if (res.transferred <= 0) {
      toast.error("لا توجد كمية كافية في المخزن");
      return;
    }
    setDisplayQty(String(res.split.displayStock));
    setWarehouseQty(String(res.split.warehouseStock));
    toast.success(`تم تحويل ${res.transferred} ${product.unit} من المخزن إلى العرض`);
    void qc.invalidateQueries({ queryKey: ["products"] });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>توزيع العرض والمخزن — {product.name}</DialogTitle>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={handleSave}>
          <div className="grid grid-cols-2 gap-3">
            <Field label="المعروض في المحل">
              <Input
                type="number"
                min="0"
                step="any"
                value={displayQty}
                onChange={(e) => setDisplayQty(e.target.value)}
                autoFocus
              />
            </Field>
            <Field label="الكمية في المخزن">
              <Input
                type="number"
                min="0"
                step="any"
                value={warehouseQty}
                onChange={(e) => setWarehouseQty(e.target.value)}
              />
            </Field>
          </div>

          <div className="rounded-xl border border-border bg-surface-subtle/50 p-3 space-y-2">
            <p className="text-xs font-bold text-foreground">تحويل سريع من المخزن إلى العرض</p>
            <div className="flex items-center gap-2">
              <Input
                type="number"
                min="1"
                step="any"
                className="w-24 h-8"
                value={transferAmt}
                onChange={(e) => setTransferAmt(e.target.value)}
              />
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={handleQuickTransfer}
                className="gap-1.5"
              >
                <ArrowLeftRight className="size-3.5" />
                <span>تحويل للعرض</span>
              </Button>
            </div>
          </div>

          <div className="rounded-xl border border-primary/25 bg-primary/5 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-foreground">
                دفعات المخزن بأسعار مختلفة (الأحدث يُباع أولاً)
              </p>
              <span className="text-[10px] font-bold text-primary num">
                {batches.length} دفعة نشطة
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <Input
                type="number"
                min="0"
                step="any"
                placeholder="الكمية"
                className="h-8 text-xs"
                value={batchQty}
                onChange={(e) => setBatchQty(e.target.value)}
              />
              <Input
                type="number"
                min="0"
                step="any"
                placeholder="سعر البيع"
                className="h-8 text-xs"
                value={batchSellPrice}
                onChange={(e) => setBatchSellPrice(e.target.value)}
              />
              <Input
                type="number"
                min="0"
                step="any"
                placeholder="سعر التكلفة"
                className="h-8 text-xs"
                value={batchCostPrice}
                onChange={(e) => setBatchCostPrice(e.target.value)}
              />
              <Input
                type="text"
                placeholder="اسم/ملاحظة"
                className="h-8 text-xs"
                value={batchLabel}
                onChange={(e) => setBatchLabel(e.target.value)}
              />
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleAddBatch}
              className="w-full h-8 text-xs font-bold"
            >
              + إضافة دفعة جديدة للمخزن
            </Button>
            {batches.length > 0 && (
              <div className="max-h-36 overflow-y-auto space-y-1.5 pt-1">
                {batches.map((b, idx) => (
                  <div
                    key={b.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold truncate">{b.label}</span>
                        {idx === 0 && (
                          <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700 dark:text-emerald-300">
                            الأحدث · يُباع أولاً
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-muted-foreground num">
                        الكمية: {qty(b.quantity)} · بيع: {b.sellPrice} · تكلفة: {b.costPrice}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-7 text-danger hover:bg-danger/10 shrink-0"
                      onClick={() => handleDeleteBatch(b.id)}
                      title="حذف الدفعة"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              إلغاء
            </Button>
            <Button type="submit">حفظ التوزيع</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
