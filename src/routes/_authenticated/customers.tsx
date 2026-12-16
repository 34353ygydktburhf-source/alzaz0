import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import {
  Camera,
  Copy,
  FileSpreadsheet,
  HandCoins,
  Pencil,
  Plus,
  ReceiptText,
  RotateCcw,
  Shield,
  Trash2,
  Users,
  Wallet,
  ZoomIn,
} from "lucide-react";
import { useState, type ChangeEvent } from "react";
import { toast } from "sonner";

import { useRegisterAiContext } from "@/components/ai/liv-ai-context";
import { EmptyState } from "@/components/app/empty-state";
import { livEntityProps } from "@/lib/ai/lens";
import { Field } from "@/components/app/field";
import { Money } from "@/components/app/money";
import { PageHeader } from "@/components/app/page-header";
import { SearchField } from "@/components/app/search-field";
import { StatCard } from "@/components/app/stat-card";
import { InvoiceDetailsDialog } from "@/components/sales/invoice-details";
import { PaymentDialog } from "@/components/sales/payment-dialog";
import { WhatsAppIconButton } from "@/components/app/whatsapp-link";
import { WhatsAppReminderDialog } from "@/components/app/whatsapp-reminder-dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { currentStaffQuery } from "@/hooks/use-current-staff";
import { canManageCatalog, errorMessage } from "@/lib/catalog";
import { formatDate, formatDateTime, formatMoney, formatNumber } from "@/lib/format";
import { PAYMENT_LABELS, round2, type PaymentMethod } from "@/lib/pos";
import {
  getCustomerProfileExtra,
  readImageFileAsDataUrl,
  saveCustomerProfileExtra,
  type CustomerProfileExtra,
} from "@/lib/profiles-media";
import {
  collectCustomerPayment,
  customerActivityQuery,
  customerSummariesQuery,
  saveCustomer,
  type CustomerSummary,
} from "@/lib/sales-data";
import { pageMeta } from "@/lib/seo";

export const Route = createFileRoute("/_authenticated/customers")({
  head: () => ({ meta: pageMeta("العملاء", "بيانات العملاء وسجل مشترياتهم وأرصدتهم.") }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(customerSummariesQuery),
      context.queryClient.ensureQueryData(currentStaffQuery),
    ]),
  component: CustomersPage,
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

function CustomersPage() {
  const { data: customers } = useSuspenseQuery(customerSummariesQuery);
  const { data: staff } = useSuspenseQuery(currentStaffQuery);
  const canEdit = canManageCatalog(staff?.roles ?? []);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [editing, setEditing] = useState<CustomerSummary | "new" | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);

  useRegisterAiContext({
    module: "customers",
    pageTitle: "العملاء",
    selectedCustomerId: viewing,
    filters: { search, filter },
  });

  const q = search.trim().toLowerCase();
  const filtered = customers.filter(
    (c) =>
      (!q || c.name.toLowerCase().includes(q) || (c.phone ?? "").includes(q)) &&
      (filter === "all" || (filter === "due" && c.balance > 0)),
  );
  const totalDue = round2(customers.reduce((s, c) => s + Math.max(0, c.balance), 0));
  const dueCount = customers.filter((c) => c.balance > 0).length;
  const current = viewing ? (customers.find((c) => c.id === viewing) ?? null) : null;

  const handleExport = () => {
    const rows = [
      ["العميل", "الهاتف", "عدد الفواتير", "صافي المشتريات", "الرصيد الآجل", "آخر شراء"],
      ...filtered.map((c) => [
        c.name,
        c.phone ?? "",
        String(c.purchases_count),
        String(c.purchases_total),
        String(c.balance),
        c.last_purchase_at ? formatDate(c.last_purchase_at) : "—",
      ]),
    ];
    const csv =
      "\uFEFF" + rows.map((r) => r.map((x) => `"${x.replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "قائمة-العملاء.csv";
    a.click();
    URL.revokeObjectURL(url);
    toast.success("تم تصدير قائمة العملاء بنجاح");
  };

  return (
    <div className="page-container space-y-5">
      <PageHeader
        title="العملاء"
        description="بيانات العملاء وسجل مشترياتهم والأرصدة الآجلة."
        actions={
          <div className="flex items-center gap-2">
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
            <Button onClick={() => setEditing("new")}>
              <Plus /> عميل جديد
            </Button>
          </div>
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard
          label="عدد العملاء"
          value={<span className="num">{formatNumber(customers.length)}</span>}
          icon={Users}
        />
        <StatCard
          label="إجمالي الأرصدة الآجلة"
          value={<Money value={totalDue} />}
          icon={Wallet}
          tone="warning"
        />
        <StatCard
          label="عملاء عليهم رصيد"
          value={<span className="num">{formatNumber(dueCount)}</span>}
          icon={HandCoins}
          tone="danger"
        />
      </div>
      <Card className="p-4">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row">
          <SearchField
            value={search}
            onValueChange={setSearch}
            placeholder="ابحث بالاسم أو رقم الهاتف…"
          />
          <Select value={filter} onValueChange={setFilter}>
            <SelectTrigger className="sm:w-56" aria-label="التصفية">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">كل العملاء</SelectItem>
              <SelectItem value="due">عليهم رصيد آجل</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {filtered.length === 0 ? (
          <EmptyState
            icon={Users}
            title={customers.length ? "لا توجد نتائج" : "لا يوجد عملاء بعد"}
            description={
              customers.length
                ? "جرّب بحثاً مختلفاً"
                : "أضف عميلاً هنا أو من شاشة البيع عند البيع الآجل"
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>العميل</TableHead>
                <TableHead>الهاتف</TableHead>
                <TableHead>عدد الفواتير</TableHead>
                <TableHead>صافي المشتريات</TableHead>
                <TableHead>الرصيد الآجل</TableHead>
                <TableHead>آخر شراء</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((c) => {
                const extra = getCustomerProfileExtra(c.id);
                return (
                  <TableRow
                    key={c.id}
                    className="cursor-pointer"
                    onClick={() => setViewing(c.id)}
                    {...livEntityProps("customer", c.id)}
                  >
                    <TableCell className="font-bold text-foreground">
                      <div className="flex items-center gap-2.5">
                        <Avatar className="size-8 border border-border shrink-0">
                          {extra.avatarDataUrl && (
                            <AvatarImage
                              src={extra.avatarDataUrl}
                              alt={c.name}
                              className="object-cover"
                            />
                          )}
                          <AvatarFallback className="bg-primary/10 text-primary text-xs font-bold">
                            {c.name.slice(0, 2)}
                          </AvatarFallback>
                        </Avatar>
                        <span>{c.name}</span>
                      </div>
                    </TableCell>
                    <TableCell className="num" dir="ltr">
                      {c.phone ? (
                        <div className="inline-flex items-center gap-1.5">
                          <span className="num" dir="ltr">
                            {c.phone}
                          </span>
                          <WhatsAppIconButton phone={c.phone} size="xs" />
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void navigator.clipboard.writeText(c.phone!);
                              toast.success(`تم نسخ رقم الهاتف: ${c.phone}`);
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
                    <TableCell className="num">{formatNumber(c.purchases_count)}</TableCell>
                    <TableCell>
                      <Money value={c.purchases_total} className="font-medium" />
                    </TableCell>
                    <TableCell>
                      {c.balance > 0 ? (
                        <Money value={c.balance} tone="negative" />
                      ) : (
                        <Badge variant="success">لا يوجد</Badge>
                      )}
                    </TableCell>
                    <TableCell className="num whitespace-nowrap">
                      {c.last_purchase_at ? formatDate(c.last_purchase_at) : "—"}
                    </TableCell>
                    <TableCell>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={(e) => {
                          e.stopPropagation();
                          setViewing(c.id);
                        }}
                      >
                        البروفايل
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>
      {editing && (
        <CustomerDialog
          customer={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {current && (
        <CustomerDetails
          customer={current}
          canEdit={canEdit}
          onEdit={() => {
            setViewing(null);
            setEditing(current);
          }}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  );
}

function CustomerDialog({
  customer,
  onClose,
}: {
  customer: CustomerSummary | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    name: customer?.name ?? "",
    phone: customer?.phone ?? "",
    address: customer?.address ?? "",
    notes: customer?.notes ?? "",
  });
  const [extra, setExtra] = useState<CustomerProfileExtra>(() =>
    customer ? getCustomerProfileExtra(customer.id) : {},
  );
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const handleImageUpload = async (
    field: "avatarDataUrl" | "guaranteeImageDataUrl",
    e: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readImageFileAsDataUrl(file, 700);
      setExtra((prev) => ({ ...prev, [field]: dataUrl }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "تعذر تحميل الصورة");
    }
  };

  const save = useMutation({
    mutationFn: () => saveCustomer(customer?.id ?? null, form),
    onSuccess: (savedId) => {
      const targetId =
        customer?.id ??
        (typeof savedId === "string" ? savedId : (savedId as unknown as { id?: string } | null | undefined)?.id);
      if (targetId) saveCustomerProfileExtra(targetId, extra);
      toast.success(customer ? "تم حفظ بروفايل العميل" : "تمت إضافة العميل");
      void qc.invalidateQueries({ queryKey: ["customers"] });
      onClose();
    },
    onError: (e) =>
      toast.error(
        errorMessage(e).includes("القيمة مستخدمة") ? "رقم الهاتف مسجل لعميل آخر" : errorMessage(e),
      ),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90dvh] flex flex-col overflow-hidden p-0">
        <DialogHeader className="px-6 pt-5 pb-3 border-b border-border/50 shrink-0">
          <DialogTitle>{customer ? "تعديل بروفايل العميل" : "إضافة عميل جديد"}</DialogTitle>
          <DialogDescription>
            أدخل بيانات العميل وصورته الشخصية وصورة الضمان أو المستند.
          </DialogDescription>
        </DialogHeader>
        <form
          id="customer-form"
          className="flex-1 overflow-y-auto scrollbar-thin px-6 py-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          {/* Avatar + Guarantee Image Row */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-dashed border-border bg-surface-subtle/40 p-3 flex items-center gap-3">
              <Avatar className="size-12 border border-border shrink-0">
                {extra.avatarDataUrl && (
                  <AvatarImage
                    src={extra.avatarDataUrl}
                    alt="صورة العميل"
                    className="object-cover"
                  />
                )}
                <AvatarFallback className="bg-primary/10 text-primary font-bold">
                  {(form.name || "ع").slice(0, 2)}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-bold text-foreground">صورة البروفايل</p>
                <div className="flex items-center gap-1 mt-1">
                  <label className="cursor-pointer inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-[10px] font-bold hover:bg-surface-subtle">
                    <Camera className="size-3 text-primary" />
                    <span>{extra.avatarDataUrl ? "تغيير" : "رفع"}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleImageUpload("avatarDataUrl", e)}
                    />
                  </label>
                  {extra.avatarDataUrl && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="size-6 text-destructive"
                      onClick={() => setExtra((p) => ({ ...p, avatarDataUrl: "" }))}
                    >
                      <Trash2 className="size-3" />
                    </Button>
                  )}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-dashed border-border bg-surface-subtle/40 p-3 flex items-center gap-3">
              {extra.guaranteeImageDataUrl ? (
                <img
                  src={extra.guaranteeImageDataUrl}
                  alt="الضمان"
                  className="size-12 rounded-lg border border-border object-cover shrink-0"
                />
              ) : (
                <div className="flex size-12 items-center justify-center rounded-lg border border-border bg-surface text-muted-foreground shrink-0">
                  <Shield className="size-5" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-bold text-foreground">صورة الضمان / الهوية</p>
                <div className="flex items-center gap-1 mt-1">
                  <label className="cursor-pointer inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-[10px] font-bold hover:bg-surface-subtle">
                    <Camera className="size-3 text-primary" />
                    <span>{extra.guaranteeImageDataUrl ? "تغيير" : "رفع"}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleImageUpload("guaranteeImageDataUrl", e)}
                    />
                  </label>
                  {extra.guaranteeImageDataUrl && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="size-6 text-destructive"
                      onClick={() => setExtra((p) => ({ ...p, guaranteeImageDataUrl: "" }))}
                    >
                      <Trash2 className="size-3" />
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-surface-subtle/40 p-3.5 space-y-3">
            <p className="text-xs font-extrabold text-primary">البيانات الأساسية والتواصل</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="اسم العميل *">
                <Input
                  placeholder="مثال: أحمد محمد"
                  value={form.name}
                  onChange={(e) => set("name")(e.target.value)}
                  required
                  autoFocus
                />
              </Field>
              <Field label="رقم الهاتف (واتساب تلقائي)">
                <div className="relative flex items-center gap-1.5">
                  <Input
                    dir="ltr"
                    inputMode="tel"
                    placeholder="01012345678"
                    value={form.phone}
                    onChange={(e) => set("phone")(e.target.value)}
                    className="flex-1"
                  />
                  <WhatsAppIconButton phone={form.phone} size="sm" className="shrink-0" />
                </div>
              </Field>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-surface-subtle/40 p-3.5 space-y-3">
            <p className="text-xs font-extrabold text-muted-foreground">معلومات إضافية (اختياري)</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="العنوان / المنطقة">
                <Input
                  placeholder="مثال: مدينة نصر"
                  value={form.address}
                  maxLength={200}
                  onChange={(e) => set("address")(e.target.value)}
                />
              </Field>
              <Field label="الرقم القومي">
                <Input
                  dir="ltr"
                  placeholder="اختياري"
                  value={extra.nationalId ?? ""}
                  onChange={(e) => setExtra((p) => ({ ...p, nationalId: e.target.value }))}
                />
              </Field>
            </div>
            <Field label="ملاحظات عن العميل">
              <Textarea
                placeholder="أي ملاحظات تخص التوصيل أو التعامل أو الحد الائتماني..."
                value={form.notes}
                maxLength={500}
                rows={2}
                onChange={(e) => set("notes")(e.target.value)}
              />
            </Field>
          </div>
        </form>
        <DialogFooter className="px-6 py-3 border-t border-border/50 bg-surface-subtle/30 shrink-0">
          <Button type="button" variant="secondary" onClick={onClose}>
            إلغاء
          </Button>
          <Button
            type="submit"
            form="customer-form"
            loading={save.isPending}
            disabled={!form.name.trim()}
          >
            {customer ? "حفظ التعديلات" : "إضافة العميل"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const KIND = {
  sale: { label: "فاتورة بيع", icon: ReceiptText, variant: "primary" },
  return: { label: "مرتجع", icon: RotateCcw, variant: "info" },
  payment: { label: "تحصيل دفعة", icon: HandCoins, variant: "success" },
} as const;

function CustomerDetails({
  customer,
  canEdit,
  onEdit,
  onClose,
}: {
  customer: CustomerSummary;
  canEdit: boolean;
  onEdit: () => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { data: activity, isPending } = useQuery(customerActivityQuery(customer.id));
  const [paying, setPaying] = useState(false);
  const [remindOpen, setRemindOpen] = useState(false);
  const [invoice, setInvoice] = useState<number | null>(null);
  const [zoomGuarantee, setZoomGuarantee] = useState(false);
  const extra = getCustomerProfileExtra(customer.id);

  const collect = useMutation({
    mutationFn: (v: { amount: number; method: PaymentMethod; note: string }) =>
      collectCustomerPayment(customer.id, v.amount, v.method, v.note),
    onSuccess: (r) => {
      toast.success(`تم تحصيل ${formatMoney(r.amount)} — المتبقي ${formatMoney(r.balance)}`);
      void qc.invalidateQueries({ queryKey: ["customers"] });
      void qc.invalidateQueries({ queryKey: ["pos-shift"] });
      setPaying(false);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <>
      <Dialog open={!invoice && !paying} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="sm:max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden p-0">
          {/* Customer Profile Header Banner */}
          <div className="bg-gradient-to-l from-primary/15 via-primary-soft/20 to-surface border-b border-border px-6 py-4 shrink-0">
            <div className="flex items-center gap-4">
              <Avatar className="size-16 border-2 border-primary/30 shadow-sm shrink-0">
                {extra.avatarDataUrl && (
                  <AvatarImage
                    src={extra.avatarDataUrl}
                    alt={customer.name}
                    className="object-cover"
                  />
                )}
                <AvatarFallback className="bg-primary/15 text-primary text-lg font-black">
                  {customer.name.slice(0, 2)}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1 space-y-1">
                <DialogTitle className="text-lg font-black">{customer.name}</DialogTitle>
                <DialogDescription className="flex flex-wrap items-center gap-2 text-xs">
                  {customer.phone && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="num font-semibold" dir="ltr">
                        {customer.phone}
                      </span>
                      <WhatsAppIconButton phone={customer.phone} size="xs" />
                    </span>
                  )}
                  {customer.address && <span>· {customer.address}</span>}
                  {extra.nationalId && <span className="num">· قومي: {extra.nationalId}</span>}
                  {!customer.phone &&
                    !customer.address &&
                    !extra.nationalId &&
                    "لا توجد بيانات اتصال"}
                </DialogDescription>
              </div>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto scrollbar-thin p-6 space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-border bg-surface-subtle/50 p-3.5">
                <p className="text-xs text-muted-foreground">عدد الفواتير</p>
                <p className="num text-lg font-bold mt-0.5">
                  {formatNumber(customer.purchases_count)}
                </p>
              </div>
              <div className="rounded-xl border border-primary/20 bg-primary-soft/20 p-3.5">
                <p className="text-xs text-primary font-semibold">صافي المشتريات</p>
                <Money value={customer.purchases_total} className="text-lg mt-0.5 text-primary" />
              </div>
              <div className="rounded-xl border border-border bg-surface-subtle/50 p-3.5">
                <p className="text-xs text-muted-foreground">الرصيد الآجل</p>
                <Money
                  value={customer.balance}
                  tone={customer.balance > 0 ? "negative" : "default"}
                  className="text-lg mt-0.5"
                />
              </div>
            </div>

            {extra.guaranteeImageDataUrl && (
              <div className="rounded-xl border border-border bg-surface-subtle/30 p-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <img
                    src={extra.guaranteeImageDataUrl}
                    alt="صورة الضمان"
                    className="h-14 w-20 rounded-lg border border-border object-cover cursor-pointer"
                    onClick={() => setZoomGuarantee(true)}
                  />
                  <div>
                    <p className="text-xs font-extrabold text-foreground flex items-center gap-1.5">
                      <Shield className="size-3.5 text-primary" />
                      صورة الضمان / المستند المرفق
                    </p>
                    <p className="text-[11px] text-muted-foreground">اضغط للمعاينة بالحجم الكامل</p>
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setZoomGuarantee(true)}
                  className="gap-1 text-xs"
                >
                  <ZoomIn className="size-3.5" />
                  <span>تكبير</span>
                </Button>
              </div>
            )}

            {customer.notes && (
              <p className="rounded-lg border border-border p-3 text-sm text-muted-foreground">
                {customer.notes}
              </p>
            )}
            <div className="grid gap-2">
              <h3 className="font-bold">سجل الحركات</h3>
              {isPending ? (
                <Skeleton className="h-24" />
              ) : !activity?.length ? (
                <p className="text-sm text-muted-foreground">لا توجد حركات بعد.</p>
              ) : (
                <ul className="grid gap-2">
                  {activity.map((a) => {
                    const k = KIND[a.kind];
                    const Icon = k.icon;
                    const no = a.kind === "sale" ? a.no : a.invoice_no;
                    return (
                      <li key={`${a.kind}-${a.no}`}>
                        <button
                          type="button"
                          disabled={!no}
                          onClick={() => no && setInvoice(no)}
                          className="flex w-full items-center justify-between gap-3 rounded-xl border border-border p-3 text-start text-sm transition-colors enabled:hover:bg-surface-subtle"
                        >
                          <span className="flex items-center gap-3">
                            <Icon className="size-4 text-muted-foreground" aria-hidden />
                            <span>
                              <span className="font-semibold">
                                {k.label} <span className="num">#{a.no}</span>
                              </span>
                              {a.kind === "return" && a.invoice_no ? (
                                <span className="text-muted-foreground">
                                  {" "}
                                  من فاتورة <span className="num">#{a.invoice_no}</span>
                                </span>
                              ) : null}
                              <span className="block text-xs text-muted-foreground">
                                {formatDateTime(a.created_at)} · {PAYMENT_LABELS[a.method]}
                                {a.note ? ` · ${a.note}` : ""}
                              </span>
                            </span>
                          </span>
                          <Money
                            value={a.kind === "sale" ? a.amount : -a.amount}
                            tone={a.kind === "sale" ? "default" : "positive"}
                          />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
          <DialogFooter className="px-6 py-3 border-t border-border/50 bg-surface-subtle/30 shrink-0 gap-2">
            {canEdit && (
              <Button variant="secondary" onClick={onEdit}>
                <Pencil /> تعديل البروفايل
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => setRemindOpen(true)}
              className="gap-1.5 text-emerald-700 dark:text-emerald-300"
            >
              <span>تذكير واتساب</span>
            </Button>
            {customer.balance > 0 && (
              <Button onClick={() => setPaying(true)}>
                <HandCoins /> تحصيل دفعة
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <WhatsAppReminderDialog
        open={remindOpen}
        onOpenChange={setRemindOpen}
        recipientName={customer.name}
        phone={customer.phone}
        title="تذكير العميل عبر واتساب"
        templates={[
          {
            label: "تذكير بسداد الآجل",
            body:
              customer.balance > 0
                ? `مرحباً ${customer.name}، نود تذكيركم بلطف بوجود رصيد آجل مستحق بقيمة ${formatMoney(customer.balance)} لدى متجرنا. نشكركم لتعاونكم!`
                : `مرحباً ${customer.name}، شكراً لتعاملكم الدائم معنا!`,
          },
          {
            label: "ملخص الحساب والفواتير",
            body: `مرحباً ${customer.name}، ملخص حسابكم لدينا: عدد الفواتير ${customer.purchases_count}، إجمالي المشتريات ${formatMoney(customer.purchases_total)}، والرصيد المتبقي ${formatMoney(customer.balance)}.`,
          },
        ]}
      />
      {zoomGuarantee && extra.guaranteeImageDataUrl && (
        <Dialog open onOpenChange={(o) => !o && setZoomGuarantee(false)}>
          <DialogContent className="sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>صورة الضمان / المستند — {customer.name}</DialogTitle>
            </DialogHeader>
            <img
              src={extra.guaranteeImageDataUrl}
              alt="صورة الضمان"
              className="w-full max-h-[70vh] object-contain rounded-xl border border-border"
            />
          </DialogContent>
        </Dialog>
      )}
      {paying && (
        <PaymentDialog
          open
          onOpenChange={(o) => !o && setPaying(false)}
          title={`تحصيل دفعة من ${customer.name}`}
          owedLabel="الرصيد المستحق"
          owed={customer.balance}
          hint="الدفعات النقدية تُضاف إلى درج ورديتك المفتوحة."
          submitLabel="تحصيل"
          loading={collect.isPending}
          onSubmit={(v) => collect.mutate(v)}
        />
      )}
      {invoice !== null && (
        <InvoiceDetailsDialog invoiceNo={invoice} onClose={() => setInvoice(null)} />
      )}
    </>
  );
}
