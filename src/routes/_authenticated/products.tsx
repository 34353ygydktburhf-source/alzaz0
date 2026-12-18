import { shortUnit } from "@/lib/format";
import { saveExportedFile } from "@/lib/desktop-bridge";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useRegisterAiContext } from "@/components/ai/liv-ai-context";
import { livEntityProps } from "@/lib/ai/lens";
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  DollarSign,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  LayoutGrid,
  List,
  Package,
  Pencil,
  Plus,
  Scale,
  Sparkles,
  Tags,
  Trash2,
  TrendingUp,
  Undo2,
  Upload,
  Wand2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { EmptyState } from "@/components/app/empty-state";
import { Field } from "@/components/app/field";
import { Money } from "@/components/app/money";
import { PageHeader } from "@/components/app/page-header";
import { SearchField } from "@/components/app/search-field";
import { StatCard } from "@/components/app/stat-card";
import { ProductIconPickerDialog } from "@/components/pos/product-icon-picker";
import { ProductImportDialog } from "@/components/pos/product-import-dialog";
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
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { currentStaffQuery } from "@/hooks/use-current-staff";
import { supabase } from "@/integrations/supabase/client";
import {
  canManageCatalog,
  categoriesQuery,
  errorMessage,
  productsQuery,
  type Product,
} from "@/lib/catalog";
import { formatNumber } from "@/lib/format";
import { getStoredMockUser } from "@/lib/mock-auth";
import {
  addMockCategory,
  deleteMockCategory,
  addMockProduct,
  deleteMockProduct,
  saveMockProducts,
  updateMockProduct,
} from "@/lib/mock-data";
import { isWeightUnit, round2 } from "@/lib/pos";
import {
  getEffectiveProductPrice,
  getProductDiscountRules,
  setProductDiscountRule,
} from "@/lib/product-discounts";
import {
  getStoredProductIcon,
  resolveProductIcon,
  setStoredCategoryIcon,
  setStoredProductIcon,
} from "@/lib/product-icons";
import {
  clearSectionSnapshot,
  downloadJsonBackup,
  getSectionSnapshot,
  saveSectionSnapshot,
} from "@/lib/section-snapshots";
import { pageMeta } from "@/lib/seo";
import { stockStatus, stockStatusLabel } from "@/lib/stock";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/products")({
  head: () => ({ meta: pageMeta("المنتجات", "إدارة المنتجات والأصناف والأسعار والباركود.") }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(productsQuery),
      context.queryClient.ensureQueryData(categoriesQuery),
      context.queryClient.ensureQueryData(currentStaffQuery),
    ]),
  component: ProductsPage,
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
type StatusFilter = "all" | "ok" | "low" | "out" | "inactive";

function ProductsPage() {
  const qc = useQueryClient();
  const { data: products } = useSuspenseQuery(productsQuery);
  const { data: categories } = useSuspenseQuery(categoriesQuery);
  const { data: staff } = useSuspenseQuery(currentStaffQuery);
  const canEdit = canManageCatalog(staff?.roles ?? []);
  const isOwner = staff?.roles.includes("admin") ?? false;

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");
  const [editing, setEditing] = useState<Product | "new" | null>(null);
  const [deleting, setDeleting] = useState<Product | null>(null);
  const [catOpen, setCatOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [snapshotTick, setSnapshotTick] = useState(0);

  useRegisterAiContext({
    module: "products",
    pageTitle: "المنتجات",
    selectedProductId: editing && editing !== "new" ? editing.id : null,
    filters: { search, category, statusFilter, viewMode },
  });

  const catName = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);

  const savedSnapshot = useMemo(
    () => getSectionSnapshot<Product[]>("products"),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [snapshotTick],
  );

  // KPI Metrics
  const stats = useMemo(() => {
    let retailVal = 0;
    let costVal = 0;
    let inactiveCount = 0;
    for (const p of products) {
      if (!p.is_active) inactiveCount++;
      const qty = Math.max(0, p.stock);
      retailVal += qty * p.price;
      costVal += qty * p.cost;
    }
    return {
      total: products.length,
      inactiveCount,
      retailVal: round2(retailVal),
      costVal: round2(costVal),
      expectedProfit: round2(retailVal - costVal),
    };
  }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const matchesQuery =
        !q || p.name.toLowerCase().includes(q) || (p.barcode ?? "").toLowerCase().includes(q);
      const matchesCat = category === "all" || p.category_id === category;
      const st = stockStatus(p.stock, p.min_stock);
      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "inactive" ? !p.is_active : p.is_active && st === statusFilter);
      return matchesQuery && matchesCat && matchesStatus;
    });
  }, [products, search, category, statusFilter]);

  const toggleActive = useMutation({
    mutationFn: async (p: Product) => {
      saveSectionSnapshot("products", `تغيير حالة "${p.name}"`, products);
      setSnapshotTick((t) => t + 1);
      const next = !p.is_active;
      if (getStoredMockUser()) {
        updateMockProduct(p.id, { is_active: next });
        return next;
      }
      const { error } = await supabase.from("products").update({ is_active: next }).eq("id", p.id);
      if (error) throw error;
      return next;
    },
    onSuccess: (next) => {
      toast.success(next ? "تم تفعيل المنتج للبيع" : "تم إيقاف المنتج عن البيع");
      void qc.invalidateQueries({ queryKey: ["products"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const handleResetProducts = async () => {
    saveSectionSnapshot("products", "تصفير قائمة المنتجات", products);
    setSnapshotTick((t) => t + 1);

    if (getStoredMockUser()) {
      saveMockProducts([]);
      void qc.invalidateQueries({ queryKey: ["products"] });
      toast.success("تم تصفير قائمة المنتجات مع الاحتفاظ بنسخة احتياطية للاستعادة");
    } else {
      // In live DB, deactivate all active products rather than destructive delete to preserve invoice history FKs
      const { error } = await supabase
        .from("products")
        .update({ is_active: false })
        .neq("id", "00000000-0000-0000-0000-000000000000");
      if (error) {
        toast.error(errorMessage(error));
      } else {
        void qc.invalidateQueries({ queryKey: ["products"] });
        toast.success("تم إيقاف وتصفير المنتجات النشطة مع الاحتفاظ بنسخة احتياطية");
      }
    }
    setResetConfirmOpen(false);
  };

  const handleUndoProducts = async () => {
    const snap = getSectionSnapshot<Product[]>("products");
    if (!snap) return;

    if (getStoredMockUser()) {
      saveMockProducts(snap.data);
      clearSectionSnapshot("products");
      setSnapshotTick((t) => t + 1);
      void qc.invalidateQueries({ queryKey: ["products"] });
      toast.success("تم التراجع واستعادة حالة المنتجات السابقة بنجاح");
    } else {
      // Restore active states and values in Supabase
      for (const item of snap.data) {
        await supabase
          .from("products")
          .update({
            name: item.name,
            price: item.price,
            cost: item.cost,
            is_active: item.is_active,
            min_stock: item.min_stock,
          })
          .eq("id", item.id);
      }
      clearSectionSnapshot("products");
      setSnapshotTick((t) => t + 1);
      void qc.invalidateQueries({ queryKey: ["products"] });
      toast.success("تمت استعادة بيانات المنتجات السابقة");
    }
  };

  const handleExportCsv = () => {
    const rows: string[][] = [
      [
        "المنتج",
        "الباركود",
        "التصنيف",
        "سعر البيع",
        "التكلفة",
        "الربح للوحدة",
        "الكمية",
        "الوحدة",
        "الحالة",
      ],
      ...filtered.map((p) => [
        p.name,
        p.barcode ?? "",
        p.category_id ? (catName.get(p.category_id) ?? "") : "",
        String(p.price),
        String(p.cost),
        String(round2(p.price - p.cost)),
        String(p.stock),
        p.unit,
        p.is_active ? stockStatusLabel[stockStatus(p.stock, p.min_stock)] : "موقوف",
      ]),
    ];
    const csv =
      "\uFEFF" + rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n");
    const fileName = "قائمة-المنتجات.csv";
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

  return (
    <div className="page-container space-y-5">
      <PageHeader
        title="المنتجات والأصناف"
        description={`${formatNumber(products.length)} منتج في ${formatNumber(categories.length)} تصنيف`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {/* Section Undo Button */}
            {canEdit && savedSnapshot && (
              <Button
                variant="secondary"
                size="sm"
                onClick={handleUndoProducts}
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
                title="تصفير المنتجات للبدء بقائمة جديدة مع حفظ نسخة احتياطية"
              >
                <Trash2 className="size-3.5" />
                <span>تصفير المنتجات</span>
              </Button>
            )}

            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                downloadJsonBackup("backup-products.json", products);
                toast.success("تم تنزيل نسخة احتياطية من المنتجات");
              }}
              title="حفظ نسخة احتياطية JSON"
              className="gap-1.5 text-muted-foreground hover:text-foreground"
            >
              <Download className="size-3.5" />
            </Button>

            {canEdit && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setImportOpen(true)}
                className="gap-1.5 font-bold"
                title="استيراد منتجات من ملف JSON (دمج وجمع الكميات أو استبدال الكل)"
              >
                <Upload className="size-4 text-primary" />
                <span className="hidden sm:inline">استيراد JSON</span>
              </Button>
            )}

            <Button
              variant="secondary"
              size="sm"
              onClick={handleExportCsv}
              className="gap-1.5 font-bold"
            >
              <FileSpreadsheet className="size-4 text-success" />
              <span className="hidden sm:inline">تصدير</span>
            </Button>

            {canEdit && (
              <>
                <Button variant="secondary" size="sm" onClick={() => setCatOpen(true)}>
                  <Tags className="size-4" /> تصنيف جديد
                </Button>
                <Button size="sm" onClick={() => setEditing("new")}>
                  <Plus className="size-4" /> منتج جديد
                </Button>
              </>
            )}
          </div>
        }
      />

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="إجمالي الأصناف"
          value={<span className="num">{formatNumber(stats.total)}</span>}
          icon={Boxes}
          hint={
            stats.inactiveCount > 0 ? `${stats.inactiveCount} موقوف عن البيع` : "كل الأصناف نشطة"
          }
        />
        <StatCard
          label="قيمة المخزون بسعر البيع"
          value={<Money value={stats.retailVal} />}
          icon={TrendingUp}
          tone="info"
        />
        <StatCard
          label="قيمة المخزون بالتكلفة"
          value={<Money value={stats.costVal} />}
          icon={Package}
          tone="warning"
        />
        <StatCard
          label="الربح المتوقع من المخزون"
          value={<Money value={stats.expectedProfit} />}
          icon={DollarSign}
          tone="success"
        />
      </div>

      {/* Filters & View Switcher Card */}
      <Card className="p-4 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-col gap-3 sm:flex-row">
            <SearchField
              value={search}
              onValueChange={setSearch}
              barcode
              placeholder="ابحث بالاسم أو الباركود…"
            />
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger className="sm:w-52" aria-label="التصنيف">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">كل التصنيفات</SelectItem>
                {categories.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-wrap items-center gap-2 justify-between lg:justify-end">
            {/* Status Filter Pills */}
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: "all", label: "الكل" },
                  { id: "ok", label: "متوفر" },
                  { id: "low", label: "منخفض" },
                  { id: "out", label: "نفد" },
                  { id: "inactive", label: "موقوف" },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStatusFilter(s.id)}
                  className={cn(
                    "rounded-full px-3 py-1 text-[11px] font-bold border transition-all",
                    statusFilter === s.id
                      ? "bg-primary text-primary-foreground border-primary shadow-2xs"
                      : "bg-surface-subtle text-muted-foreground border-border hover:text-foreground",
                  )}
                >
                  {s.label}
                </button>
              ))}
            </div>

            {/* Table vs Cards View Mode */}
            <div className="flex items-center rounded-xl border border-border bg-surface-subtle p-1 gap-1">
              <button
                type="button"
                onClick={() => setViewMode("table")}
                className={cn(
                  "flex size-7 items-center justify-center rounded-lg transition",
                  viewMode === "table"
                    ? "bg-surface text-primary shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
                title="عرض جدول"
              >
                <List className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode("cards")}
                className={cn(
                  "flex size-7 items-center justify-center rounded-lg transition",
                  viewMode === "cards"
                    ? "bg-surface text-primary shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
                title="عرض بطاقات"
              >
                <LayoutGrid className="size-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Products List / Grid */}
        {filtered.length === 0 ? (
          <EmptyState
            icon={Package}
            title={products.length ? "لا توجد نتائج مطابقة" : "قائمة المنتجات فارغة"}
            description={
              products.length
                ? "جرّب بحثاً أو فلتر حالة مختلفاً"
                : "أضف أول منتج لبدء البيع، أو اضغط تراجع لاستعادة القائمة السابقة"
            }
            action={
              canEdit && (
                <Button onClick={() => setEditing("new")}>
                  <Plus /> منتج جديد
                </Button>
              )
            }
          />
        ) : viewMode === "cards" ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filtered.map((p) => {
              const s = stockStatus(p.stock, p.min_stock);
              const iconMeta = resolveProductIcon(p.name, p.id);
              const margin = p.price > 0 ? round2(((p.price - p.cost) / p.price) * 100) : 0;
              return (
                <div
                  key={p.id}
                  className={cn(
                    "flex flex-col justify-between rounded-2xl border p-4 transition-all hover:shadow-md",
                    !p.is_active
                      ? "opacity-60 bg-surface-subtle/50 border-border"
                      : "bg-surface border-border-strong/60",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div
                      className={cn(
                        "flex size-11 items-center justify-center rounded-xl border shrink-0",
                        iconMeta.bgClass,
                      )}
                    >
                      {iconMeta.render("size-7")}
                    </div>
                    <Badge variant={!p.is_active ? "outline" : statusVariant[s]}>
                      {!p.is_active ? "موقوف" : stockStatusLabel[s]}
                    </Badge>
                  </div>

                  <div className="my-3">
                    <h3 className="font-extrabold text-sm text-foreground line-clamp-2">
                      {p.name}
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                      {p.category_id && (
                        <span className="rounded bg-surface-subtle px-1.5 py-0.5 font-semibold border border-border/50">
                          {catName.get(p.category_id)}
                        </span>
                      )}
                      {p.barcode && <span className="font-mono">{p.barcode}</span>}
                    </div>
                  </div>

                  <div className="pt-2.5 border-t border-border/50 flex items-center justify-between text-xs">
                    <div>
                      <span className="text-base font-black text-primary num">
                        <Money value={p.price} />
                      </span>
                      <span className="block text-[10px] text-success font-bold">
                        ربح: {margin}%
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      {canEdit && (
                        <>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            onClick={() => toggleActive.mutate(p)}
                            title={p.is_active ? "إيقاف عن البيع" : "تفعيل للبيع"}
                          >
                            {p.is_active ? (
                              <Eye className="size-4 text-success" />
                            ) : (
                              <EyeOff className="size-4 text-muted-foreground" />
                            )}
                          </Button>
                          <Button size="icon-sm" variant="secondary" onClick={() => setEditing(p)}>
                            <Pencil className="size-3.5" />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>المنتج</TableHead>
                <TableHead>الباركود</TableHead>
                <TableHead>التصنيف</TableHead>
                <TableHead>سعر البيع</TableHead>
                <TableHead>التكلفة</TableHead>
                <TableHead>الربح</TableHead>
                <TableHead>الكمية</TableHead>
                <TableHead>الحالة</TableHead>
                {canEdit && <TableHead className="sticky left-0 z-10 bg-card/95 backdrop-blur-sm border-r border-border/50 text-center whitespace-nowrap">الإجراءات</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((p) => {
                const s = stockStatus(p.stock, p.min_stock);
                const iconMeta = resolveProductIcon(p.name, p.id);
                const margin = p.price > 0 ? round2(((p.price - p.cost) / p.price) * 100) : 0;
                const isLoss = p.price < p.cost;
                return (
                  <TableRow
                    key={p.id}
                    className={cn(!p.is_active && "opacity-60")}
                    {...livEntityProps("product", p.id)}
                  >
                    <TableCell className="font-semibold">
                      <div className="flex items-center gap-2.5">
                        <div
                          className={`flex size-9 items-center justify-center rounded-xl border shrink-0 ${iconMeta.bgClass}`}
                        >
                          {iconMeta.render("size-6")}
                        </div>
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="truncate max-w-[180px] font-bold text-foreground">
                            {p.name}
                          </span>
                          {isWeightUnit(p.unit) && (
                            <Badge
                              variant="info"
                              className="text-[9px] px-1.5 py-0 gap-0.5 shrink-0"
                            >
                              <Scale className="size-2.5" />
                              بالكيلو
                            </Badge>
                          )}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="num font-mono text-xs" dir="ltr">
                      {p.barcode ?? "—"}
                    </TableCell>
                    <TableCell>
                      {p.category_id ? (
                        <Badge variant="outline" className="text-[11px] font-semibold">
                          {catName.get(p.category_id)}
                        </Badge>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="font-black text-primary">
                      {(() => {
                        const eff = getEffectiveProductPrice(p);
                        return eff.hasDiscount ? (
                          <div className="flex flex-col leading-tight">
                            <div className="flex items-center gap-1">
                              <Money
                                value={eff.effectivePrice}
                                className="text-emerald-600 dark:text-emerald-400"
                              />
                              <Badge variant="success" className="text-[9px] px-1 py-0">
                                خصم
                              </Badge>
                            </div>
                            <span className="text-[10px] text-muted-foreground line-through num">
                              {formatNumber(eff.originalPrice)} ج.م
                            </span>
                          </div>
                        ) : (
                          <Money value={p.price} />
                        );
                      })()}
                    </TableCell>
                    <TableCell className="font-semibold text-foreground/80">
                      <Money value={p.cost} />
                    </TableCell>
                    <TableCell>
                      <span
                        className={cn(
                          "text-xs font-bold num",
                          isLoss ? "text-destructive" : "text-success",
                        )}
                      >
                        {margin}%
                      </span>
                    </TableCell>
                    <TableCell className="num font-bold whitespace-nowrap">
                      {formatNumber(p.stock, 2).replace(/[.,٫]0+$/, "")} {shortUnit(p.unit)}
                    </TableCell>
                    <TableCell>
                      <Badge variant={!p.is_active ? "outline" : statusVariant[s]}>
                        {!p.is_active ? "موقوف" : stockStatusLabel[s]}
                      </Badge>
                    </TableCell>
                    {canEdit && (
                      <TableCell className="sticky left-0 z-10 bg-card/95 backdrop-blur-sm border-r border-border/50 whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1">
                          <Switch
                            checked={p.is_active}
                            aria-label={
                              p.is_active ? `إخفاء ${p.name} من البيع` : `إظهار ${p.name} في البيع`
                            }
                            title={
                              p.is_active
                                ? "ظاهر في شاشة البيع (اضغط للإخفاء)"
                                : "مخفي عن البيع (اضغط للإظهار)"
                            }
                            onCheckedChange={() => toggleActive.mutate(p)}
                          />
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`تعديل ${p.name}`}
                            onClick={() => setEditing(p)}
                          >
                            <Pencil className="size-4" />
                          </Button>
                          {isOwner && (
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              aria-label={`حذف ${p.name}`}
                              title="حذف المنتج نهائياً (للمالك)"
                              onClick={() => setDeleting(p)}
                              className="text-destructive/70 hover:text-destructive hover:bg-destructive/10"
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          )}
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

      {editing && (
        <ProductDialog
          product={editing === "new" ? null : editing}
          allProducts={products}
          isOwner={staff?.roles.includes("admin") ?? false}
          onSwitchProduct={(p) => setEditing(p)}
          onSnapshotSaved={() => setSnapshotTick((t) => t + 1)}
          onClose={() => setEditing(null)}
        />
      )}
      <CategoryDialog open={catOpen} onClose={() => setCatOpen(false)} />

      <ProductImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        existingProducts={products}
        categories={categories}
        createCategory={(name) => addMockCategory(name)}
        onCommit={(nextProducts, summary) => {
          saveSectionSnapshot(
            "products",
            summary.mode === "merge" ? "قبل دمج منتجات JSON" : "قبل استبدال منتجات JSON",
            products,
          );
          setSnapshotTick((t) => t + 1);
          saveMockProducts(nextProducts);
          void qc.invalidateQueries({ queryKey: ["products"] });
          if (summary.createdCategoriesCount > 0) {
            void qc.invalidateQueries({ queryKey: ["categories"] });
          }
          if (summary.mode === "merge") {
            toast.success(
              `تم إضافة ${formatNumber(summary.addedCount)} منتج جديد وجمع كمية ${formatNumber(summary.mergedCount)} منتج موجود`,
            );
          } else {
            toast.success(
              `تم استبدال القائمة وإضافة ${formatNumber(summary.addedCount)} منتج من الملف`,
            );
          }
        }}
      />

      <ConfirmDialog
        open={resetConfirmOpen}
        onOpenChange={setResetConfirmOpen}
        title="تصفير قائمة المنتجات؟"
        description="سيتم حفظ نسخة احتياطية من كافة المنتجات الحالية أولاً، ثم تفريغ القائمة لتتمكن من إضافة منتجاتك الجديدة. يمكنك الضغط على (تراجع واستعادة) في أي وقت."
        confirmLabel="نعم، صفّر المنتجات"
        tone="danger"
        onConfirm={handleResetProducts}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`حذف "${deleting?.name}" من المحل؟`}
        description="سيتم حذف هذا المنتج من قائمة المحل وحفظ نسخة احتياطية في سجل التراجع قبل الحذف."
        confirmLabel="نعم، احذف المنتج"
        tone="danger"
        onConfirm={async () => {
          if (!deleting || !isOwner) return;
          try {
            saveSectionSnapshot("products", `حذف "${deleting.name}"`, products);
            setSnapshotTick((t) => t + 1);
            if (getStoredMockUser()) {
              deleteMockProduct(deleting.id);
            } else {
              const { error } = await supabase.from("products").delete().eq("id", deleting.id);
              if (error) throw error;
            }
            setProductDiscountRule(deleting.id, null);
            toast.success(`تم حذف "${deleting.name}" من المحل`);
            setDeleting(null);
            void qc.invalidateQueries({ queryKey: ["products"] });
          } catch (e) {
            toast.error(errorMessage(e));
          }
        }}
      />
    </div>
  );
}

function ProductDialog({
  product,
  allProducts,
  isOwner,
  onSwitchProduct,
  onSnapshotSaved,
  onClose,
}: {
  product: Product | null;
  allProducts: Product[];
  isOwner: boolean;
  onSwitchProduct: (p: Product) => void;
  onSnapshotSaved: () => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { data: categories } = useSuspenseQuery(categoriesQuery);
  const [selectedIcon, setSelectedIcon] = useState<string | null>(() =>
    getStoredProductIcon(product?.id),
  );
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [isActive, setIsActive] = useState(product?.is_active ?? true);
  const existingRule = product ? getProductDiscountRules()[product.id] : undefined;
  const [discountEnabled, setDiscountEnabled] = useState(Boolean(existingRule?.enabled));
  const [salePrice, setSalePrice] = useState(
    existingRule?.enabled ? String(existingRule.salePrice) : "",
  );
  const [scannedExisting, setScannedExisting] = useState<Product | null>(null);
  const [form, setForm] = useState({
    name: product?.name ?? "",
    barcode: product?.barcode ?? "",
    category_id: product?.category_id ?? "none",
    price: String(product?.price ?? ""),
    cost: String(product?.cost ?? ""),
    unit: product?.unit ?? "قطعة",
    min_stock: String(product?.min_stock ?? "0"),
    opening: "",
  });
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const currentIconMeta = resolveProductIcon(form.name || "منتج", product?.id, selectedIcon);
  const numPrice = Number(form.price) || 0;
  const numCost = Number(form.cost) || 0;
  const numSalePrice = Number(salePrice) || 0;
  const effectivePrice =
    discountEnabled && numSalePrice >= 0 && numSalePrice < numPrice ? numSalePrice : numPrice;
  const discountDiff = round2(Math.max(0, numPrice - effectivePrice));
  const unitProfit = round2(effectivePrice - numCost);
  const marginPct = effectivePrice > 0 ? round2((unitProfit / effectivePrice) * 100) : 0;
  const isSellingAtLoss = effectivePrice > 0 && numCost > 0 && effectivePrice < numCost;

  const generateBarcode = () => {
    const code = "622" + Math.floor(100000000 + Math.random() * 900000000);
    set("barcode")(code);
    setScannedExisting(null);
  };

  const save = useMutation({
    mutationFn: async () => {
      if (!form.name.trim()) throw new Error("اسم المنتج مطلوب");
      // Save snapshot of current products before modifying so user can undo
      saveSectionSnapshot(
        "products",
        product ? `تعديل "${product.name}"` : `إضافة "${form.name.trim()}"`,
        allProducts,
      );
      onSnapshotSaved();

      const row = {
        name: form.name.trim(),
        barcode: form.barcode.trim() || null,
        category_id: form.category_id === "none" ? null : form.category_id,
        price: numPrice,
        cost: numCost,
        unit: form.unit.trim() || "قطعة",
        min_stock: Number(form.min_stock) || 0,
        is_active: isActive,
      };

      if (getStoredMockUser()) {
        const opening = Number(form.opening) || 0;
        if (product) {
          updateMockProduct(product.id, row);
          setStoredProductIcon(product.id, selectedIcon);
          if (isOwner)
            setProductDiscountRule(
              product.id,
              discountEnabled ? { enabled: true, salePrice: numSalePrice } : null,
            );
        } else {
          const created = addMockProduct({
            ...row,
            stock: opening,
          });
          setStoredProductIcon(created.id, selectedIcon);
          if (isOwner && discountEnabled)
            setProductDiscountRule(created.id, { enabled: true, salePrice: numSalePrice });
        }
        return;
      }

      if (product) {
        const { error } = await supabase.from("products").update(row).eq("id", product.id);
        if (error) throw error;
        setStoredProductIcon(product.id, selectedIcon);
        if (isOwner)
          setProductDiscountRule(
            product.id,
            discountEnabled ? { enabled: true, salePrice: numSalePrice } : null,
          );
      } else {
        const { data, error } = await supabase.from("products").insert(row).select("id").single();
        if (error) throw error;
        setStoredProductIcon(data.id, selectedIcon);
        if (isOwner && discountEnabled)
          setProductDiscountRule(data.id, { enabled: true, salePrice: numSalePrice });
        const opening = Number(form.opening);
        if (opening > 0) {
          const { error: mErr } = await supabase.from("inventory_movements").insert({
            product_id: data.id,
            movement_type: "in",
            quantity: opening,
            reason: "رصيد افتتاحي",
          });
          if (mErr) throw mErr;
        }
      }
    },
    onSuccess: () => {
      toast.success(product ? "تم حفظ التعديلات" : "تمت إضافة المنتج");
      void qc.invalidateQueries({ queryKey: ["products"] });
      void qc.invalidateQueries({ queryKey: ["inventory-movements"] });
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <>
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="sm:max-w-xl max-h-[90dvh] flex flex-col overflow-hidden p-0">
          <DialogHeader className="px-6 pt-5 pb-3 border-b border-border/50 shrink-0">
            <DialogTitle>{product ? "تعديل منتج" : "منتج جديد"}</DialogTitle>
          </DialogHeader>
          <form
            id="product-form"
            className="flex-1 overflow-y-auto scrollbar-thin px-6 py-4 grid gap-3 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            <Field label="اسم المنتج" className="sm:col-span-2">
              <Input value={form.name} onChange={(e) => set("name")(e.target.value)} autoFocus />
              {(() => {
                const norm = (s: string) => s.trim().toLowerCase().replace(/\u0640/g, "").replace(/\s+/g, " ");
                const q = norm(form.name);
                if (q.length < 2) return null;
                const nameMatch = allProducts.find(
                  (p) => p.id !== product?.id && norm(p.name) === q,
                );
                if (!nameMatch) return null;
                return (
                  <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px]">
                    <span className="font-bold text-amber-700 dark:text-amber-300 truncate">
                      تنبيه: منتج بنفس الاسم مسجل بالفعل (المتاح: {formatNumber(nameMatch.stock)})
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-6 px-2 text-[10px] font-bold shrink-0"
                      onClick={() => onSwitchProduct(nameMatch)}
                    >
                      تعديله
                    </Button>
                  </div>
                );
              })()}
            </Field>

            <Field label="الباركود (يدعم القارئ مباشرة)">
              <div className="flex gap-1.5">
                <Input
                  dir="ltr"
                  value={form.barcode}
                  onChange={(e) => {
                    const val = e.target.value;
                    set("barcode")(val);
                    const match = val.trim()
                      ? allProducts.find((p) => p.barcode === val.trim() && p.id !== product?.id)
                      : undefined;
                    setScannedExisting(match ?? null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      const match = form.barcode.trim()
                        ? allProducts.find(
                            (p) => p.barcode === form.barcode.trim() && p.id !== product?.id,
                          )
                        : undefined;
                      if (match) {
                        setScannedExisting(match);
                        toast.info(`هذا الباركود مسجل للمنتج: "${match.name}"`);
                      } else if (form.barcode.trim()) {
                        toast.success("تم التقاط الباركود بنجاح");
                      }
                    }
                  }}
                  placeholder="امسح بالماكينة أو اتركه اختيارياً"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  onClick={generateBarcode}
                  title="توليد باركود تلقائي"
                >
                  <Wand2 className="size-4 text-primary" />
                </Button>
              </div>
              {scannedExisting && (
                <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px]">
                  <span className="font-bold text-amber-700 dark:text-amber-300 truncate">
                    مسجل مسبقاً: {scannedExisting.name}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="h-6 px-2 text-[10px] font-bold shrink-0"
                    onClick={() => onSwitchProduct(scannedExisting)}
                  >
                    فتح للتعديل
                  </Button>
                </div>
              )}
            </Field>

            <Field label="التصنيف">
              <Select value={form.category_id} onValueChange={set("category_id")}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">بدون تصنيف</SelectItem>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field label="سعر البيع">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={form.price}
                onChange={(e) => set("price")(e.target.value)}
              />
            </Field>
            <Field label="التكلفة">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={form.cost}
                onChange={(e) => set("cost")(e.target.value)}
              />
            </Field>

            {/* Live Profit Margin Indicator */}
            {(numPrice > 0 || numCost > 0) && (
              <div
                className={cn(
                  "sm:col-span-2 flex items-center justify-between rounded-xl border px-3.5 py-2 text-xs font-bold",
                  isSellingAtLoss
                    ? "border-destructive/30 bg-destructive-soft/20 text-destructive"
                    : "border-success/30 bg-success-soft/20 text-success",
                )}
              >
                <div className="flex items-center gap-2">
                  {isSellingAtLoss ? (
                    <AlertTriangle className="size-4" />
                  ) : (
                    <CheckCircle2 className="size-4" />
                  )}
                  <span>
                    {isSellingAtLoss
                      ? "تنبيه: سعر البيع أقل من التكلفة!"
                      : "هامش الربح المتوقع للوحدة:"}
                  </span>
                </div>
                <span className="num font-mono inline-flex items-center gap-1">
                  <Money value={unitProfit} className="text-xs" /> ({marginPct}%)
                </span>
              </div>
            )}

            {/* Owner-only Product Discount Offer */}
            {isOwner && (
              <div className="sm:col-span-2 rounded-xl border border-violet-500/30 bg-violet-500/5 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-extrabold text-violet-700 dark:text-violet-300 block">
                      تفعيل خصم خاص على المنتج (للمالك فقط)
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      يُخصم الفرق تلقائياً من الربح ويُسجل في تقارير الخصومات دون الإخلال بالتكلفة
                    </span>
                  </div>
                  <Switch
                    checked={discountEnabled}
                    onCheckedChange={(v) => {
                      setDiscountEnabled(v);
                      if (v && !salePrice && numPrice > 0) setSalePrice(String(numPrice));
                    }}
                  />
                </div>
                {discountEnabled && (
                  <div className="grid gap-3 sm:grid-cols-2 items-center pt-1">
                    <Field label="سعر العرض بعد الخصم">
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        value={salePrice}
                        onChange={(e) => setSalePrice(e.target.value)}
                      />
                    </Field>
                    <div className="rounded-lg border border-violet-500/20 bg-surface px-3 py-2 text-xs space-y-0.5">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">قيمة الخصم (تُخصم من الربح):</span>
                        <Money
                          value={discountDiff}
                          className="text-violet-700 dark:text-violet-300"
                        />
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">الربح الصافي بعد الخصم:</span>
                        <Money
                          value={unitProfit}
                          tone={unitProfit >= 0 ? "positive" : "negative"}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            <Field label="الوحدة (اختر كيلو للبيع بالوزن)">
              <div className="space-y-1.5">
                <Input value={form.unit} onChange={(e) => set("unit")(e.target.value)} />
                <div className="flex flex-wrap gap-1">
                  {["قطعة", "كيلو", "علبة", "كرتونة", "لتر"].map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => set("unit")(u)}
                      className={cn(
                        "rounded-md border px-2 py-0.5 text-[10px] font-bold transition-colors",
                        form.unit === u
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-surface-subtle text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>
            </Field>
            <Field label="حد تنبيه المخزون">
              <Input
                type="number"
                min="0"
                step="any"
                value={form.min_stock}
                onChange={(e) => set("min_stock")(e.target.value)}
              />
            </Field>
            {!product && (
              <Field label="الكمية الافتتاحية">
                <Input
                  type="number"
                  min="0"
                  step="any"
                  value={form.opening}
                  onChange={(e) => set("opening")(e.target.value)}
                />
              </Field>
            )}
            {isWeightUnit(form.unit) && (
              <div className="sm:col-span-2 flex items-center gap-2 rounded-xl border border-info/30 bg-info/10 px-3 py-2 text-[11px] font-semibold text-info">
                <Scale className="size-4 shrink-0" />
                <span>
                  المنتج مضبوط بالوزن: السعر والتكلفة والمخزون تُحسب لكل 1 كيلو، وسيفتح الميزان الذكي
                  تلقائياً في شاشة البيع.
                </span>
              </div>
            )}

            {/* Active Status Switch */}
            <div
              className={cn(
                "flex items-center justify-between rounded-xl border border-border px-3 py-2",
                !product ? "" : "sm:col-span-2",
              )}
            >
              <span className="text-xs font-bold text-foreground">متاح للبيع في الكاشير</span>
              <Switch checked={isActive} onCheckedChange={setIsActive} />
            </div>

            {/* Two-Column Visual Icon Picker Trigger */}
            <div className="sm:col-span-2 pt-2 border-t border-border/50">
              <div className="flex items-center justify-between rounded-xl border border-border bg-surface-subtle/50 p-3">
                <div className="flex items-center gap-3">
                  <div
                    className={cn(
                      "flex size-11 items-center justify-center rounded-xl border shrink-0",
                      currentIconMeta.bgClass,
                    )}
                  >
                    {currentIconMeta.render("size-7")}
                  </div>
                  <div>
                    <span className="text-xs font-bold text-foreground block">
                      أيقونة المنتج: {currentIconMeta.label}
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {selectedIcon ? "مختارة يدوياً" : "تعرّف تلقائي ذكي حسب الاسم"}
                    </span>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setIconPickerOpen(true)}
                  className="gap-1.5 text-xs font-bold"
                >
                  <Sparkles className="size-3.5 text-primary" />
                  <span>اختيار من المكتبة</span>
                </Button>
              </div>
            </div>
          </form>
          <DialogFooter className="px-6 py-3 border-t border-border/50 bg-surface-subtle/30 shrink-0">
            <Button type="button" variant="secondary" onClick={onClose}>
              إلغاء
            </Button>
            <Button type="submit" form="product-form" loading={save.isPending}>
              حفظ
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ProductIconPickerDialog
        open={iconPickerOpen}
        onOpenChange={setIconPickerOpen}
        productName={form.name}
        selectedKey={selectedIcon}
        onSelect={setSelectedIcon}
      />
    </>
  );
}

function CategoryDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: categories = [] } = useSuspenseQuery(categoriesQuery);
  const { data: products = [] } = useSuspenseQuery(productsQuery);
  const [name, setName] = useState("");
  const [iconKey, setIconKey] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [showList, setShowList] = useState(true);
  const [confirmCatId, setConfirmCatId] = useState<string | null>(null);

  const removeCat = useMutation({
    mutationFn: async (id: string) => {
      if (getStoredMockUser()) {
        deleteMockCategory(id);
        return;
      }
      const { error } = await supabase.from("categories").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("تم حذف التصنيف بنجاح");
      setConfirmCatId(null);
      void qc.invalidateQueries({ queryKey: ["categories"] });
      void qc.invalidateQueries({ queryKey: ["products"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const save = useMutation({
    mutationFn: async () => {
      if (!name.trim()) throw new Error("اسم التصنيف مطلوب");
      if (getStoredMockUser()) {
        const created = addMockCategory(name.trim());
        if (iconKey) setStoredCategoryIcon(created.id, iconKey);
        return;
      }
      const { data, error } = await supabase
        .from("categories")
        .insert({ name: name.trim() })
        .select("id")
        .single();
      if (error) throw error;
      if (data?.id && iconKey) setStoredCategoryIcon(data.id, iconKey);
    },
    onSuccess: () => {
      toast.success("تمت إضافة التصنيف");
      setName("");
      setIconKey(null);
      void qc.invalidateQueries({ queryKey: ["categories"] });
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>تصنيف جديد</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Field label="اسم التصنيف">
            <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </Field>
          <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface-subtle/50 p-3">
            <div>
              <p className="text-xs font-bold text-foreground">أيقونة موحّدة للتصنيف (اختياري)</p>
              <p className="text-[11px] text-muted-foreground">
                تُطبَّق تلقائياً على جميع منتجات هذا القسم
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setPickerOpen(true)}
            >
              {iconKey ? "تغيير الأيقونة" : "اختيار أيقونة"}
            </Button>
          </div>
          <ProductIconPickerDialog
            open={pickerOpen}
            onOpenChange={setPickerOpen}
            productName={name.trim() || "التصنيف"}
            selectedKey={iconKey}
            onSelect={(key) => {
              setIconKey(key);
              setPickerOpen(false);
            }}
          />
          <div className="space-y-2 border-t border-border/60 pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full justify-between text-xs font-bold"
              onClick={() => setShowList((v) => !v)}
            >
              <span>التصنيفات الموجودة ({categories.length})</span>
              <span className="text-muted-foreground">{showList ? "إخفاء" : "عرض وحذف"}</span>
            </Button>
            {showList && (
              <div className="max-h-48 overflow-y-auto space-y-1.5 rounded-xl border border-border bg-surface-subtle/40 p-2">
                {categories.length === 0 ? (
                  <p className="py-3 text-center text-xs text-muted-foreground">
                    لا توجد تصنيفات مضافة بعد.
                  </p>
                ) : (
                  categories.map((c) => {
                    const count = products.filter((p) => p.category_id === c.id).length;
                    const confirming = confirmCatId === c.id;
                    return (
                      <div
                        key={c.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-bold truncate">{c.name}</p>
                          <p className="text-[10px] text-muted-foreground">{count} منتج</p>
                        </div>
                        {confirming ? (
                          <div className="flex items-center gap-1 shrink-0">
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              className="h-6 px-2 text-[10px]"
                              loading={removeCat.isPending}
                              onClick={() => removeCat.mutate(c.id)}
                            >
                              تأكيد
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-6 px-2 text-[10px]"
                              onClick={() => setConfirmCatId(null)}
                            >
                              إلغاء
                            </Button>
                          </div>
                        ) : (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-7 text-destructive hover:bg-destructive/10 shrink-0"
                            title="حذف التصنيف"
                            onClick={() => setConfirmCatId(c.id)}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              إغلاق
            </Button>
            <Button type="submit" disabled={!name.trim()} loading={save.isPending}>
              إضافة التصنيف
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
