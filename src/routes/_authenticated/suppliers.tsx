import { saveExportedFile } from "@/lib/desktop-bridge";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import {
  Banknote,
  Copy,
  FilePlus2,
  FileSpreadsheet,
  Pencil,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
  Truck,
  Wallet,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/app/empty-state";
import { livEntityProps } from "@/lib/ai/lens";
import { Field } from "@/components/app/field";
import { Money } from "@/components/app/money";
import { PageHeader } from "@/components/app/page-header";
import { SearchField } from "@/components/app/search-field";
import { StatCard } from "@/components/app/stat-card";
import { WhatsAppIconButton } from "@/components/app/whatsapp-link";
import { PaymentBadge } from "@/components/sales/invoice-badges";
import { PaymentDialog } from "@/components/sales/payment-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { currentStaffQuery } from "@/hooks/use-current-staff";
import { canManageCatalog, errorMessage, productsQuery, type Product } from "@/lib/catalog";
import { formatDate, formatDateTime, formatMoney, formatNumber } from "@/lib/format";
import { PAYMENT_LABELS, round2, searchProducts, type PaymentMethod } from "@/lib/pos";
import { resolveProductIcon } from "@/lib/product-icons";
import { purchaseDraftError, purchaseTotal } from "@/lib/sales";
import { stockStatus } from "@/lib/stock";
import { cn } from "@/lib/utils";
import {
  createPurchase,
  localDay,
  recordSupplierPayment,
  saveSupplier,
  supplierLedgerQuery,
  supplierSummariesQuery,
  type SupplierSummary,
} from "@/lib/sales-data";
import { pageMeta } from "@/lib/seo";

export const Route = createFileRoute("/_authenticated/suppliers")({
  head: () => ({ meta: pageMeta("الموردون", "بيانات الموردين وفواتير الشراء والمستحقات.") }),
  loader: async ({ context }) => {
    const staff = await context.queryClient.ensureQueryData(currentStaffQuery);
    if (!canManageCatalog(staff?.roles ?? [])) return;
    await Promise.all([
      context.queryClient.ensureQueryData(supplierSummariesQuery),
      context.queryClient.ensureQueryData(productsQuery),
    ]);
  },
  component: SuppliersGate,
  errorComponent: ({ error }) => <ErrorBox error={error} />,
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

function SuppliersGate() {
  const { data: staff } = useSuspenseQuery(currentStaffQuery);
  if (!canManageCatalog(staff?.roles ?? [])) {
    return (
      <div className="page-container">
        <PageHeader title="الموردون" />
        <Card className="p-4">
          <EmptyState icon={ShieldAlert} title="هذه الشاشة للمشرفين ومديري النظام فقط" />
        </Card>
      </div>
    );
  }
  return <SuppliersPage />;
}

function SuppliersPage() {
  const { data: suppliers } = useSuspenseQuery(supplierSummariesQuery);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<SupplierSummary | "new" | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [purchaseFor, setPurchaseFor] = useState<string | "pick" | null>(null);

  const q = search.trim().toLowerCase();
  const filtered = suppliers.filter(
    (s) =>
      !q ||
      s.name.toLowerCase().includes(q) ||
      s.company.toLowerCase().includes(q) ||
      (s.phone ?? "").includes(q),
  );
  const totalDue = round2(suppliers.reduce((a, s) => a + Math.max(0, s.balance), 0));
  const totalPurchases = round2(suppliers.reduce((a, s) => a + s.purchases_total, 0));
  const current = viewing ? (suppliers.find((s) => s.id === viewing) ?? null) : null;

  const handleExport = () => {
    const rows = [
      ["المورد", "الشركة", "الهاتف", "عدد الفواتير", "إجمالي المشتريات", "المستحق له"],
      ...filtered.map((s) => [
        s.name,
        s.company || "—",
        s.phone ?? "",
        String(s.purchases_count),
        String(s.purchases_total),
        String(s.balance),
      ]),
    ];
    const csv =
      "\uFEFF" + rows.map((r) => r.map((x) => `"${x.replace(/"/g, '""')}"`).join(",")).join("\n");
    const fileName = "قائمة-الموردين.csv";
    void saveExportedFile(fileName, csv, "text/csv;charset=utf-8;", false);
    toast.success("تم تصدير قائمة الموردين بنجاح");
  };

  return (
    <div className="page-container space-y-5">
      <PageHeader
        title="الموردون"
        description="بيانات الموردين وفواتير الشراء والمستحقات."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={handleExport}
              disabled={!filtered.length}
              className="gap-1.5 font-bold"
            >
              <FileSpreadsheet className="size-4 text-success" />
              <span className="hidden sm:inline">تصدير Excel</span>
            </Button>
            <Button variant="secondary" onClick={() => setEditing("new")}>
              <Plus /> مورد جديد
            </Button>
            <Button onClick={() => setPurchaseFor("pick")} disabled={!suppliers.length}>
              <FilePlus2 /> فاتورة شراء
            </Button>
          </div>
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard
          label="عدد الموردين"
          value={<span className="num">{formatNumber(suppliers.length)}</span>}
          icon={Truck}
        />
        <StatCard
          label="إجمالي المشتريات"
          value={<Money value={totalPurchases} />}
          icon={Banknote}
          tone="info"
        />
        <StatCard
          label="المستحق للموردين"
          value={<Money value={totalDue} />}
          icon={Wallet}
          tone="danger"
        />
      </div>
      <Card className="p-4">
        <div className="mb-4">
          <SearchField
            value={search}
            onValueChange={setSearch}
            placeholder="ابحث بالاسم أو الشركة أو الهاتف…"
          />
        </div>
        {filtered.length === 0 ? (
          <EmptyState
            icon={Truck}
            title={suppliers.length ? "لا توجد نتائج" : "لا يوجد موردون بعد"}
            description={suppliers.length ? "جرّب بحثاً مختلفاً" : "أضف أول مورد لتسجيل فواتير الشراء"}
            action={
              !suppliers.length && (
                <Button onClick={() => setEditing("new")}>
                  <Plus /> مورد جديد
                </Button>
              )
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>المورد</TableHead>
                <TableHead>الهاتف</TableHead>
                <TableHead>فواتير الشراء</TableHead>
                <TableHead>إجمالي المشتريات</TableHead>
                <TableHead>المدفوع</TableHead>
                <TableHead>المستحق</TableHead>
                <TableHead>آخر شراء</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((s) => (
                <TableRow
                  key={s.id}
                  className="cursor-pointer"
                  onClick={() => setViewing(s.id)}
                  {...livEntityProps("supplier", s.id, s.name)}
                >
                  <TableCell>
                    <span className="font-semibold">{s.name}</span>
                    {s.company && (
                      <span className="block text-xs text-muted-foreground">{s.company}</span>
                    )}
                    {!s.is_active && (
                      <Badge variant="neutral" className="mt-1">
                        موقوف
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="num" dir="ltr">
                    {s.phone ? (
                      <div className="inline-flex items-center gap-1.5">
                        <span>{s.phone}</span>
                        <WhatsAppIconButton phone={s.phone} size="xs" />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void navigator.clipboard.writeText(s.phone!);
                            toast.success(`تم نسخ رقم هاتف المورد: ${s.phone}`);
                          }}
                          title="نسخ رقم الهاتف"
                          className="p-1 rounded-md text-muted-foreground hover:text-primary hover:bg-primary/10 transition"
                        >
                          <Copy className="size-3" />
                        </button>
                      </div>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="num">{formatNumber(s.purchases_count)}</TableCell>
                  <TableCell>
                    <Money value={s.purchases_total} className="font-medium" />
                  </TableCell>
                  <TableCell>
                    <Money value={s.paid_total} className="font-medium text-muted-foreground" />
                  </TableCell>
                  <TableCell>
                    {s.balance > 0 ? (
                      <Money value={s.balance} tone="negative" />
                    ) : (
                      <Badge variant="success">لا يوجد</Badge>
                    )}
                  </TableCell>
                  <TableCell className="num whitespace-nowrap">
                    {s.last_purchase_at ? formatDate(s.last_purchase_at) : "—"}
                  </TableCell>
                  <TableCell>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={(e) => {
                        e.stopPropagation();
                        setViewing(s.id);
                      }}
                    >
                      التفاصيل
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      {editing && (
        <SupplierDialog
          supplier={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {current && (
        <SupplierDetails
          supplier={current}
          onEdit={() => {
            setViewing(null);
            setEditing(current);
          }}
          onPurchase={() => {
            setViewing(null);
            setPurchaseFor(current.id);
          }}
          onClose={() => setViewing(null)}
        />
      )}
      {purchaseFor && (
        <PurchaseDialog
          suppliers={suppliers.filter((s) => s.is_active || s.id === purchaseFor)}
          supplierId={purchaseFor === "pick" ? null : purchaseFor}
          onClose={() => setPurchaseFor(null)}
        />
      )}
    </div>
  );
}

function SupplierDialog({
  supplier,
  onClose,
}: {
  supplier: SupplierSummary | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    name: supplier?.name ?? "",
    company: supplier?.company ?? "",
    phone: supplier?.phone ?? "",
    notes: supplier?.notes ?? "",
    is_active: supplier?.is_active ?? true,
  });
  const save = useMutation({
    mutationFn: () => saveSupplier(supplier?.id ?? null, form),
    onSuccess: () => {
      toast.success(supplier ? "تم حفظ بيانات المورد" : "تمت إضافة المورد");
      void qc.invalidateQueries({ queryKey: ["suppliers"] });
      onClose();
    },
    onError: (e) =>
      toast.error(
        errorMessage(e).includes("القيمة مستخدمة") ? "رقم الهاتف مسجل لمورد آخر" : errorMessage(e),
      ),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{supplier ? "تعديل مورد" : "مورد جديد"}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Field label="اسم المورد">
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              autoFocus
            />
          </Field>
          <Field label="الشركة">
            <Input
              value={form.company}
              onChange={(e) => setForm({ ...form, company: e.target.value })}
            />
          </Field>
          <Field label="رقم الهاتف (واتساب تلقائي)">
            <div className="flex items-center gap-1.5">
              <Input
                dir="ltr"
                inputMode="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="flex-1"
              />
              <WhatsAppIconButton phone={form.phone} size="sm" className="shrink-0" />
            </div>
          </Field>
          <label className="flex items-center justify-between gap-3 self-end rounded-lg border border-border px-3 py-2.5 text-sm font-medium">
            <span>مورد نشط</span>
            <Switch
              checked={form.is_active}
              onCheckedChange={(v) => setForm({ ...form, is_active: v })}
            />
          </label>
          <Field label="ملاحظات" className="sm:col-span-2">
            <Textarea
              value={form.notes}
              maxLength={500}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </Field>
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              إلغاء
            </Button>
            <Button type="submit" loading={save.isPending}>
              حفظ
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SupplierDetails({
  supplier,
  onEdit,
  onPurchase,
  onClose,
}: {
  supplier: SupplierSummary;
  onEdit: () => void;
  onPurchase: () => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { data, isPending } = useQuery(supplierLedgerQuery(supplier.id));
  const [paying, setPaying] = useState(false);
  const pay = useMutation({
    mutationFn: (v: { amount: number; method: PaymentMethod; note: string }) =>
      recordSupplierPayment(supplier.id, v.amount, v.method, v.note),
    onSuccess: (r) => {
      toast.success(`تم تسجيل الدفعة — المتبقي للمورد ${formatMoney(r.balance)}`);
      void qc.invalidateQueries({ queryKey: ["suppliers"] });
      setPaying(false);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <>
      <Dialog open={!paying} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{supplier.name}</DialogTitle>
            <DialogDescription className="flex flex-wrap items-center gap-2">
              {supplier.company && <span>{supplier.company}</span>}
              {supplier.phone && (
                <span className="inline-flex items-center gap-1.5">
                  {supplier.company && <span>·</span>}
                  <span className="num" dir="ltr">
                    {supplier.phone}
                  </span>
                  <WhatsAppIconButton phone={supplier.phone} size="xs" />
                </span>
              )}
              {!supplier.company && !supplier.phone && "لا توجد بيانات إضافية"}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-border bg-surface-subtle/50 p-3.5">
              <p className="text-xs text-muted-foreground">إجمالي المشتريات</p>
              <Money value={supplier.purchases_total} className="text-lg mt-0.5" />
            </div>
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3.5">
              <p className="text-xs text-emerald-700 dark:text-emerald-300">المدفوع</p>
              <Money
                value={supplier.paid_total}
                className="text-lg mt-0.5 text-emerald-700 dark:text-emerald-300"
              />
            </div>
            <div className="rounded-xl border border-border bg-surface-subtle/50 p-3.5">
              <p className="text-xs text-muted-foreground">المستحق للمورد</p>
              <Money
                value={supplier.balance}
                tone={supplier.balance > 0 ? "negative" : "default"}
                className="text-lg mt-0.5"
              />
            </div>
          </div>
          {isPending || !data ? (
            <Skeleton className="h-32" />
          ) : (
            <Tabs defaultValue="purchases">
              <TabsList>
                <TabsTrigger value="purchases">
                  فواتير الشراء ({formatNumber(data.purchases.length)})
                </TabsTrigger>
                <TabsTrigger value="payments">
                  المدفوعات ({formatNumber(data.payments.length)})
                </TabsTrigger>
              </TabsList>
              <TabsContent
                value="purchases"
                className="max-h-[40vh] overflow-y-auto scrollbar-thin"
              >
                {data.purchases.length === 0 ? (
                  <p className="p-3 text-sm text-muted-foreground">لا توجد فواتير شراء بعد.</p>
                ) : (
                  <ul className="grid gap-2">
                    {data.purchases.map((p) => (
                      <li key={p.id} className="rounded-xl border border-border p-3 text-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold">
                            فاتورة شراء <span className="num">#{p.purchase_no}</span> ·{" "}
                            <span className="num">{formatDate(p.invoice_date)}</span>
                            {p.supplier_ref && (
                              <span className="text-muted-foreground">
                                {" "}
                                · رقم المورد{" "}
                                <span className="num" dir="ltr">
                                  {p.supplier_ref}
                                </span>
                              </span>
                            )}
                          </span>
                          <Money value={p.total} />
                        </div>
                        <p className="mt-1 text-muted-foreground">
                          {p.items
                            .map(
                              (i) =>
                                `${i.product_name} × ${formatNumber(i.quantity, Number.isInteger(i.quantity) ? 0 : 2)} @ ${formatMoney(i.unit_cost, { symbol: false })}`,
                            )
                            .join("، ")}
                        </p>
                        {p.notes && <p className="mt-1 text-xs text-muted-foreground">{p.notes}</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </TabsContent>
              <TabsContent value="payments" className="max-h-[40vh] overflow-y-auto scrollbar-thin">
                {data.payments.length === 0 ? (
                  <p className="p-3 text-sm text-muted-foreground">لا توجد مدفوعات بعد.</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>رقم</TableHead>
                        <TableHead>التاريخ</TableHead>
                        <TableHead>الطريقة</TableHead>
                        <TableHead>المبلغ</TableHead>
                        <TableHead>ملاحظة</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.payments.map((p) => (
                        <TableRow key={p.id}>
                          <TableCell className="num" dir="ltr">
                            #{p.payment_no}
                          </TableCell>
                          <TableCell className="num whitespace-nowrap">
                            {formatDateTime(p.created_at)}
                          </TableCell>
                          <TableCell>
                            <PaymentBadge method={p.method} />
                          </TableCell>
                          <TableCell>
                            <Money value={p.amount} />
                          </TableCell>
                          <TableCell className="text-muted-foreground">{p.note || "—"}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </TabsContent>
            </Tabs>
          )}
          <DialogFooter>
            <Button variant="secondary" onClick={onEdit}>
              <Pencil /> تعديل البيانات
            </Button>
            {supplier.balance > 0 && (
              <Button variant="secondary" onClick={() => setPaying(true)}>
                <Wallet /> دفعة للمورد
              </Button>
            )}
            <Button onClick={onPurchase}>
              <FilePlus2 /> فاتورة شراء
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {paying && (
        <PaymentDialog
          open
          onOpenChange={(o) => !o && setPaying(false)}
          title={`دفعة للمورد ${supplier.name}`}
          owedLabel="المستحق للمورد"
          owed={supplier.balance}
          submitLabel="تسجيل الدفعة"
          loading={pay.isPending}
          onSubmit={(v) => pay.mutate(v)}
        />
      )}
    </>
  );
}

interface DraftLine {
  product: Product;
  quantity: string;
  unitCost: string;
}

function PurchaseDialog({
  suppliers,
  supplierId,
  onClose,
}: {
  suppliers: SupplierSummary[];
  supplierId: string | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { data: products } = useSuspenseQuery(productsQuery);
  const [supplier, setSupplier] = useState(supplierId ?? "");
  const [ref, setRef] = useState("");
  const [date, setDate] = useState(() => localDay(new Date()));
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [search, setSearch] = useState("");
  const [paid, setPaid] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("cash");

  const matches: Product[] = search.trim()
    ? searchProducts<Product>(products as Product[], search)
        .filter((p) => !lines.some((l) => l.product.id === p.id))
        .slice(0, 6)
    : [];
  const draft = lines.map((l) => ({
    productId: l.product.id,
    quantity: Number(l.quantity) || 0,
    unitCost: Number(l.unitCost),
  }));
  const total = purchaseTotal(draft);
  const paidValue = Number(paid) || 0;
  const err = !supplier ? "اختر المورد" : purchaseDraftError(draft, paidValue);

  const add = (p: Product) => {
    setLines((ls) => [...ls, { product: p, quantity: "1", unitCost: String(p.cost) }]);
    setSearch("");
  };
  const update = (id: string, patch: Partial<DraftLine>) =>
    setLines((ls) => ls.map((l) => (l.product.id === id ? { ...l, ...patch } : l)));

  const save = useMutation({
    mutationFn: () =>
      createPurchase({
        supplierId: supplier,
        items: draft.map((d) => ({
          product_id: d.productId,
          quantity: d.quantity,
          unit_cost: d.unitCost,
        })),
        paid: paidValue,
        method,
        supplierRef: ref,
        invoiceDate: date,
        notes,
      }),
    onSuccess: (r) => {
      toast.success(`تم تسجيل فاتورة الشراء رقم ${r.purchase_no} وإضافة الكميات للمخزون`);
      for (const key of [["suppliers"], ["products"], ["inventory-movements"]])
        void qc.invalidateQueries({ queryKey: key });
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>فاتورة شراء جديدة</DialogTitle>
          <DialogDescription>
            الكميات تُضاف للمخزون. سعر التكلفة في شاشة المنتجات لا يتغير.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid max-h-[70vh] gap-4 overflow-y-auto scrollbar-thin p-0.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!err) save.mutate();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="المورد">
              <Select value={supplier} onValueChange={setSupplier}>
                <SelectTrigger>
                  <SelectValue placeholder="اختر المورد" />
                </SelectTrigger>
                <SelectContent>
                  {suppliers.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="رقم فاتورة المورد (اختياري)">
              <Input
                dir="ltr"
                value={ref}
                maxLength={60}
                onChange={(e) => setRef(e.target.value)}
              />
            </Field>
            <Field label="تاريخ الفاتورة">
              <Input
                type="date"
                value={date}
                onChange={(e) => e.target.value && setDate(e.target.value)}
              />
            </Field>
          </div>

          <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
            <div className="relative flex-1">
              <SearchField
                value={search}
                onValueChange={setSearch}
                barcode
                placeholder="أضف منتجاً بالاسم أو الباركود…"
              />
              {matches.length > 0 && (
                <ul className="absolute inset-x-0 top-full z-10 mt-1 overflow-hidden rounded-xl border border-border bg-popover shadow-md">
                  {matches.map((p) => {
                    const iconMeta = resolveProductIcon(p.name, p.id);
                    return (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => add(p)}
                          className="flex w-full items-center justify-between gap-3 px-3 py-2 text-start text-sm hover:bg-surface-subtle"
                        >
                          <div className="flex items-center gap-2">
                            <div
                              className={cn(
                                "flex size-7 items-center justify-center rounded-lg border shrink-0",
                                iconMeta.bgClass,
                              )}
                            >
                              {iconMeta.render("size-4.5")}
                            </div>
                            <span className="font-semibold">{p.name}</span>
                          </div>
                          <span className="text-xs text-muted-foreground">
                            المخزون <span className="num">{formatNumber(p.stock)}</span> · التكلفة{" "}
                            <span className="num">{formatMoney(p.cost)}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="gap-1.5 font-bold shrink-0 text-primary border border-primary/20 bg-primary-soft/30 hover:bg-primary-soft"
              onClick={() => {
                const shortages = products.filter(
                  (p) =>
                    p.is_active &&
                    stockStatus(p.stock, p.min_stock) !== "ok" &&
                    !lines.some((l) => l.product.id === p.id),
                );
                if (shortages.length === 0) {
                  toast.info("لا توجد نواقص جديدة لإضافتها");
                  return;
                }
                setLines((ls) => [
                  ...ls,
                  ...shortages.map((p) => ({
                    product: p,
                    quantity: String(Math.max(5, p.min_stock * 2 - Math.max(0, p.stock))),
                    unitCost: String(p.cost),
                  })),
                ]);
                toast.success(`تمت إضافة ${shortages.length} صنف من النواقص تلقائياً`);
              }}
              title="إضافة جميع المنتجات المنخفضة أو المنتهية تلقائياً"
            >
              <Sparkles className="size-3.5" />
              <span>تعبئة من النواقص تلقائياً</span>
            </Button>
          </div>

          {lines.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              ابحث عن المنتجات وأضفها للفاتورة.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>المنتج</TableHead>
                  <TableHead className="w-28">الكمية</TableHead>
                  <TableHead className="w-32">سعر الشراء</TableHead>
                  <TableHead>الإجمالي</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {lines.map((l) => (
                  <TableRow key={l.product.id}>
                    <TableCell className="font-semibold">
                      {l.product.name}
                      <span className="block text-xs font-normal text-muted-foreground">
                        {l.product.unit}
                      </span>
                    </TableCell>
                    <TableCell>
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        inputSize="sm"
                        aria-label={`كمية ${l.product.name}`}
                        value={l.quantity}
                        onChange={(e) => update(l.product.id, { quantity: e.target.value })}
                      />
                    </TableCell>
                    <TableCell>
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        inputSize="sm"
                        aria-label={`سعر شراء ${l.product.name}`}
                        value={l.unitCost}
                        onChange={(e) => update(l.product.id, { unitCost: e.target.value })}
                      />
                    </TableCell>
                    <TableCell>
                      <Money
                        value={round2((Number(l.quantity) || 0) * (Number(l.unitCost) || 0))}
                      />
                    </TableCell>
                    <TableCell>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`حذف ${l.product.name}`}
                        onClick={() =>
                          setLines((ls) => ls.filter((x) => x.product.id !== l.product.id))
                        }
                      >
                        <Trash2 />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="المدفوع الآن">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={paid}
                placeholder="0"
                onChange={(e) => setPaid(e.target.value)}
              />
            </Field>
            <Field label="طريقة الدفع">
              <Select
                value={method}
                onValueChange={(v) => setMethod(v as PaymentMethod)}
                disabled={paidValue <= 0}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(["cash", "card", "wallet"] as const).map((m) => (
                    <SelectItem key={m} value={m}>
                      {PAYMENT_LABELS[m]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <div className="grid gap-1 rounded-xl bg-surface-subtle p-3 text-sm">
              <div className="flex justify-between font-bold">
                <span>الإجمالي</span>
                <Money value={total} />
              </div>
              <div className="flex justify-between">
                <span>المتبقي للمورد</span>
                <Money value={Math.max(0, round2(total - paidValue))} className="font-medium" />
              </div>
              <button
                type="button"
                className="text-start text-xs font-semibold text-primary hover:underline"
                onClick={() => setPaid(String(total))}
              >
                دفع الإجمالي بالكامل
              </button>
            </div>
          </div>
          <Field label="ملاحظات (اختياري)">
            <Input value={notes} maxLength={300} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          {lines.length > 0 && err && (
            <p role="alert" className="text-sm text-destructive">
              {err}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              إلغاء
            </Button>
            <Button type="submit" loading={save.isPending} disabled={!!err}>
              حفظ فاتورة الشراء
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
