import {
  getTreasuryEvents,
  MACHINE_SERVICES,
  TREASURY_ACCOUNT_LABEL,
  type TreasuryEvent,
  type TreasuryEventKind,
} from "@/lib/treasury";
import { saveExportedFile } from "@/lib/desktop-bridge";
import { useQueryClient } from "@tanstack/react-query";
import { getStoredMockUser } from "@/lib/mock-auth";
import { deleteMockInvoiceCompletely, resetAllMockInvoices } from "@/lib/mock-data";
import type { InvoiceRow } from "@/lib/sales-data";
import { keepPreviousData, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Link, createFileRoute, useRouter } from "@tanstack/react-router";
import {
  Copy,
  Eye,
  FileSpreadsheet,
  Receipt as ReceiptIcon,
  RotateCcw,
  RefreshCw,
  Search,
  Trash2,
  Wallet,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { useRegisterAiContext } from "@/components/ai/liv-ai-context";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { EmptyState } from "@/components/app/empty-state";
import { livEntityProps } from "@/lib/ai/lens";
import { Field } from "@/components/app/field";
import { Money } from "@/components/app/money";
import { PageHeader } from "@/components/app/page-header";
import { SearchField } from "@/components/app/search-field";
import { StatCard } from "@/components/app/stat-card";
import { InvoiceStatusBadge, PaymentBadge } from "@/components/sales/invoice-badges";
import { InvoiceDetailsDialog } from "@/components/sales/invoice-details";
import {
  PrintableTreasuryReceipt,
  TreasuryReceipt,
  type TreasuryReceiptData,
} from "@/components/pos/receipt";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Card } from "@/components/ui/card";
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
import { currentStaffQuery } from "@/hooks/use-current-staff";
import { canManageCatalog, errorMessage } from "@/lib/catalog";
import { formatDateTime, formatNumber } from "@/lib/format";
import { PAYMENT_LABELS, PAYMENT_METHODS, round2 } from "@/lib/pos";
import { INVOICE_STATUS_LABELS, invoiceStatus, type InvoiceStatus } from "@/lib/sales";
import { defaultInvoiceRange, invoicesQuery, type DateRange } from "@/lib/sales-data";
import { pageMeta } from "@/lib/seo";

export const Route = createFileRoute("/_authenticated/invoices")({
  head: () => ({ meta: pageMeta("الفواتير", "سجل فواتير المبيعات والبحث فيها وإعادة طباعتها.") }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(invoicesQuery(defaultInvoiceRange())),
      context.queryClient.ensureQueryData(currentStaffQuery),
    ]),
  component: InvoicesPage,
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

const STATUSES = Object.keys(INVOICE_STATUS_LABELS) as InvoiceStatus[];

function toTreasuryReceiptData(event: TreasuryEvent): TreasuryReceiptData | null {
  if (!event.receiptNo) return null;
  const amount = Number(event.amount) || 0;
  const fee = Number(event.fee) || 0;
  const customerTotal = round2(amount + fee);

  if (event.kind === "machine_tx") {
    const service = MACHINE_SERVICES.find((item) => item.id === event.serviceType);
    return {
      receiptNo: event.receiptNo,
      title: service?.label ?? event.note ?? "معاملة مكنة",
      createdAt: event.created_at,
      cashierName: event.cashierName ?? "—",
      amount,
      fee,
      customerTotal,
      balanceMovement: `خصم ${formatMoney(amount)} من رصيد المكنة`,
      cashMovement: `تحصيل ${formatMoney(customerTotal)} في درج الكاش`,
    };
  }

  if (event.kind === "wallet_withdraw") {
    return {
      receiptNo: event.receiptNo,
      title: "سحب نقدي من فودافون كاش",
      createdAt: event.created_at,
      cashierName: event.cashierName ?? "—",
      amount,
      fee,
      customerTotal,
      balanceMovement: `إضافة ${formatMoney(customerTotal)} إلى رصيد المحفظة`,
      cashMovement: `صرف ${formatMoney(amount)} من درج الكاش`,
    };
  }

  if (event.kind === "wallet_deposit") {
    return {
      receiptNo: event.receiptNo,
      title: "تحويل / إيداع إلى فودافون كاش",
      createdAt: event.created_at,
      cashierName: event.cashierName ?? "—",
      amount,
      fee,
      customerTotal,
      balanceMovement: `خصم ${formatMoney(amount)} من رصيد المحفظة`,
      cashMovement: `تحصيل ${formatMoney(customerTotal)} في درج الكاش`,
    };
  }

  return null;
}

function InvoicesPage() {
  const { data: staff } = useSuspenseQuery(currentStaffQuery);
  const isManager = canManageCatalog(staff?.roles ?? []);
  const isOwner = staff?.roles.includes("admin") ?? false;
  const [range, setRange] = useState<DateRange>(defaultInvoiceRange);
  const { data: invoices = [], isFetching, refetch } = useQuery({
    ...invoicesQuery(range),
    placeholderData: keepPreviousData,
  });
  const [search, setSearch] = useState("");
  const [method, setMethod] = useState("all");
  const [status, setStatus] = useState("all");
  const [cashier, setCashier] = useState("all");
  const qc = useQueryClient();
  const [open, setOpen] = useState<number | null>(null);
  const [deletingInvoice, setDeletingInvoice] = useState<InvoiceRow | null>(null);
  const [resetAllOpen, setResetAllOpen] = useState(false);
  const [selectedTreasuryReceipt, setSelectedTreasuryReceipt] =
    useState<TreasuryReceiptData | null>(null);
  const [printingTreasuryReceipt, setPrintingTreasuryReceipt] = useState(false);

  useRegisterAiContext({
    module: "invoices",
    pageTitle: "الفواتير",
    selectedInvoiceNo: open,
    filters: { search, method, status, cashier },
    dateRange: { from: range.from, to: range.to },
  });

  const cashiers = useMemo(() => {
    const m = new Map<string, string>();
    invoices.forEach((i) => m.set(i.cashier_id, i.cashier_name || "—"));
    return [...m.entries()];
  }, [invoices]);

  const q = search.trim().toLowerCase().replace(/^#/, "");
  const filtered = invoices.filter((i) => {
    const st = invoiceStatus(i.total, i.refunded, i.payment_method);
    const matches =
      !q ||
      String(i.invoice_no) === q ||
      (i.customer_name ?? "").toLowerCase().includes(q) ||
      (i.customer_phone ?? "").includes(q);
    return (
      matches &&
      (method === "all" || i.payment_method === method) &&
      (status === "all" || st === status) &&
      (cashier === "all" || i.cashier_id === cashier)
    );
  });

  const gross = round2(filtered.reduce((s, i) => s + i.total, 0));
  const refunded = round2(filtered.reduce((s, i) => s + i.refunded, 0));
  const lookupNo = /^\d+$/.test(q) && !filtered.length ? Number(q) : null;

  const handleExport = () => {
    const rows = [
      [
        "رقم الفاتورة",
        "التاريخ",
        "العميل",
        "الكاشير",
        "وسيلة الدفع",
        "الإجمالي",
        "المرتجع",
        "الحالة",
      ],
      ...filtered.map((i) => [
        String(i.invoice_no),
        formatDateTime(i.created_at),
        i.customer_name ?? "عميل نقدي",
        i.cashier_name || "—",
        PAYMENT_LABELS[i.payment_method] ?? i.payment_method,
        String(i.total),
        String(i.refunded),
        INVOICE_STATUS_LABELS[invoiceStatus(i.total, i.refunded, i.payment_method)],
      ]),
    ];
    const csv =
      "\uFEFF" + rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n");
    const fileName = `الفواتير-${range.from}-${range.to}.csv`;
    void saveExportedFile(fileName, csv, "text/csv;charset=utf-8;", false);
    toast.success("تم تصدير سجل الفواتير بنجاح");
  };

  const [viewTab, setViewTab] = useState<"sales" | "treasury">("sales");
  const treasuryEvents = getTreasuryEvents();
  const receiptEvents = treasuryEvents.filter((event) => Boolean(event.receiptNo));
  const KIND_LABEL: Record<TreasuryEventKind, string> = {
    wallet_withdraw: "سحب كاش من المحفظة",
    wallet_deposit: "تحويل / إيداع لعميل",
    machine_tx: "معاملة مكنة",
    fund_machine: "تغذية المكنة من الدرج",
    expense: "مصروف",
    deposit: "إيداع",
    withdraw: "سحب",
  };

  return (
    <div className="page-container space-y-5">
      <PageHeader
        title="الفواتير"
        description={
          isManager
            ? "كل فواتير المبيعات في الفترة المختارة."
            : "فواتيرك في الفترة المختارة. ابحث برقم أي فاتورة لفتحها."
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={isFetching}
              onClick={async () => {
                await qc.invalidateQueries({ queryKey: ["invoices"] });
                await refetch();
                toast.success("تم تحديث قائمة الفواتير");
              }}
              className="gap-1.5 font-semibold"
              title="إعادة تحميل أحدث الفواتير فوراً"
            >
              <RefreshCw className={`size-3.5 ${isFetching ? "animate-spin text-primary" : ""}`} />
              <span>تحديث</span>
            </Button>

            {isOwner && getStoredMockUser() && invoices.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setResetAllOpen(true)}
                className="gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive font-semibold"
                title="تصفير جميع الفواتير (للمالك فقط)"
              >
                <Trash2 className="size-3.5" />
                <span>تصفير جميع الفواتير</span>
              </Button>
            )}

            <Button
              variant="secondary"
              size="sm"
              onClick={handleExport}
              disabled={!filtered.length}
              className="gap-1.5 font-bold"
            >
              <FileSpreadsheet className="size-4 text-success" />
              <span>تصدير Excel</span>
            </Button>
          </div>
        }
      />

      <div className="inline-flex rounded-xl border border-border bg-muted/60 p-1 gap-1">
        <button
          type="button"
          onClick={() => setViewTab("sales")}
          className={`h-8 rounded-lg px-3.5 text-xs font-bold transition-all cursor-pointer ${
            viewTab === "sales"
              ? "bg-background text-foreground shadow-sm border border-border/60"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          فواتير المبيعات ({invoices.length})
        </button>
        <button
          type="button"
          onClick={() => setViewTab("treasury")}
          className={`h-8 rounded-lg px-3.5 text-xs font-bold transition-all cursor-pointer ${
            viewTab === "treasury"
              ? "bg-background text-foreground shadow-sm border border-border/60"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          إيصالات المحفظة والمكنة ({receiptEvents.length})
        </button>
      </div>

      {viewTab === "treasury" ? (
        <div className="surface-card overflow-hidden">
          {receiptEvents.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              لا توجد إيصالات عمليات مسجلة بعد. ستظهر هنا إيصالات معاملات المكنة وفودافون كاش تلقائياً.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>رقم الإيصال</TableHead>
                  <TableHead>نوع العملية</TableHead>
                  <TableHead>قيمة الخدمة</TableHead>
                  <TableHead>العمولة</TableHead>
                  <TableHead>إجمالي التعامل</TableHead>
                  <TableHead>الكاشير</TableHead>
                  <TableHead>التوقيت</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {receiptEvents.map((event) => {
                  const receipt = toTreasuryReceiptData(event);
                  const total = round2(event.amount + event.fee);
                  const kindLabel =
                    event.kind === "machine_tx"
                      ? "معاملة مكنة"
                      : event.kind === "wallet_withdraw"
                        ? "سحب فودافون كاش"
                        : "تحويل فودافون كاش";
                  return (
                    <TableRow
                      key={event.id}
                      className="cursor-pointer hover:bg-surface-subtle/60"
                      onClick={() => receipt && setSelectedTreasuryReceipt(receipt)}
                    >
                      <TableCell className="num font-bold" dir="ltr">
                        {event.receiptNo}
                      </TableCell>
                      <TableCell className="font-bold text-xs">
                        {event.kind === "machine_tx"
                          ? MACHINE_SERVICES.find((service) => service.id === event.serviceType)?.label ?? kindLabel
                          : kindLabel}
                      </TableCell>
                      <TableCell className="num font-semibold">
                        <Money value={event.amount} />
                      </TableCell>
                      <TableCell className="num font-semibold text-success">
                        <Money value={event.fee} />
                      </TableCell>
                      <TableCell className="num font-black text-primary">
                        <Money value={total} />
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {event.cashierName || "—"}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                        {formatDateTime(event.created_at)}
                      </TableCell>
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={!receipt}
                          onClick={() => receipt && setSelectedTreasuryReceipt(receipt)}
                        >
                          <Eye className="size-3.5" />
                          عرض الإيصال
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}}
        </div>
      ) : (
        <>

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard
          label="عدد الفواتير"
          value={<span className="num">{formatNumber(filtered.length)}</span>}
          icon={ReceiptIcon}
        />
        <StatCard
          label="صافي المبيعات"
          value={<Money value={round2(gross - refunded)} />}
          icon={Wallet}
          tone="success"
        />
        <StatCard
          label="المرتجعات"
          value={<Money value={refunded} />}
          icon={RotateCcw}
          tone="warning"
        />
      </div>

      <Card className="p-4">
        <div className="mb-4 grid items-end gap-3 md:grid-cols-2 xl:grid-cols-6">
          <SearchField
            className="xl:col-span-2"
            value={search}
            onValueChange={setSearch}
            placeholder="رقم الفاتورة أو اسم/هاتف العميل…"
          />
          <Field label="من">
            <Input
              type="date"
              value={range.from}
              max={range.to}
              onChange={(e) => e.target.value && setRange((r) => ({ ...r, from: e.target.value }))}
            />
          </Field>
          <Field label="إلى">
            <Input
              type="date"
              value={range.to}
              min={range.from}
              onChange={(e) => e.target.value && setRange((r) => ({ ...r, to: e.target.value }))}
            />
          </Field>
          <Field label="طريقة الدفع">
            <Select value={method} onValueChange={setMethod}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">الكل</SelectItem>
                {PAYMENT_METHODS.map((m) => (
                  <SelectItem key={m} value={m}>
                    {PAYMENT_LABELS[m]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="الحالة">
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">الكل</SelectItem>
                {STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {INVOICE_STATUS_LABELS[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {isManager && cashiers.length > 1 && (
            <Field label="الكاشير">
              <Select value={cashier} onValueChange={setCashier}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">كل الكاشيرين</SelectItem>
                  {cashiers.map(([id, name]) => (
                    <SelectItem key={id} value={id}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={ReceiptIcon}
            title={invoices.length ? "لا توجد نتائج" : "لا توجد فواتير في هذه الفترة"}
            description={
              lookupNo
                ? "الفاتورة ليست ضمن القائمة الحالية، يمكنك فتحها مباشرة برقمها."
                : "غيّر الفترة أو معايير البحث"
            }
            action={
              lookupNo && (
                <Button onClick={() => setOpen(lookupNo)}>
                  <Search /> فتح الفاتورة <span className="num">#{lookupNo}</span>
                </Button>
              )
            }
          />
        ) : (
          <div className={isFetching ? "opacity-60 transition-opacity" : undefined}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>رقم الفاتورة</TableHead>
                  <TableHead>التاريخ</TableHead>
                  <TableHead>العميل</TableHead>
                  {isManager && <TableHead>الكاشير</TableHead>}
                  <TableHead>الدفع</TableHead>
                  <TableHead>الإجمالي</TableHead>
                  <TableHead>المرتجع</TableHead>
                  <TableHead>الحالة</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((i) => (
                  <TableRow
                    key={i.id}
                    className="cursor-pointer hover:bg-surface-subtle/60"
                    onClick={() => setOpen(i.invoice_no)}
                    {...livEntityProps("invoice", i.invoice_no)}
                  >
                    <TableCell className="num font-bold" dir="ltr">
                      <div className="inline-flex items-center gap-1.5">
                        <span>#{i.invoice_no}</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void navigator.clipboard.writeText(String(i.invoice_no));
                            toast.success(`تم نسخ رقم الفاتورة: ${i.invoice_no}`);
                          }}
                          title="نسخ رقم الفاتورة"
                          className="p-1 rounded-md text-muted-foreground hover:text-primary hover:bg-primary/10 transition"
                        >
                          <Copy className="size-3.5" />
                        </button>
                      </div>
                    </TableCell>
                    <TableCell className="num whitespace-nowrap">
                      {formatDateTime(i.created_at)}
                    </TableCell>
                    <TableCell>
                      {i.customer_name ?? <span className="text-muted-foreground">عميل نقدي</span>}
                    </TableCell>
                    {isManager && <TableCell>{i.cashier_name || "—"}</TableCell>}
                    <TableCell>
                      <PaymentBadge method={i.payment_method} />
                    </TableCell>
                    <TableCell className="font-black text-primary">
                      <Money value={i.total} />
                    </TableCell>
                    <TableCell>
                      {i.refunded > 0 ? (
                        <Money value={i.refunded} className="font-bold text-warning" />
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell>
                      <InvoiceStatusBadge
                        status={invoiceStatus(i.total, i.refunded, i.payment_method)}
                      />
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`مرتجع الفاتورة ${i.invoice_no}`}
                          title="مرتجع / استبدال"
                          asChild
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Link to="/returns" search={{ invoice: i.invoice_no }}>
                            <RotateCcw className="size-3.5 text-warning" />
                          </Link>
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`عرض الفاتورة ${i.invoice_no}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpen(i.invoice_no);
                          }}
                        >
                          <Eye className="size-4" />
                        </Button>
                        {isManager && getStoredMockUser() && (
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`حذف الفاتورة ${i.invoice_no}`}
                            title="حذف الفاتورة وكل ما يتعلق بها"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeletingInvoice(i);
                            }}
                          >
                            <Trash2 className="size-3.5 text-destructive" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>
      {open !== null && <InvoiceDetailsDialog invoiceNo={open} onClose={() => setOpen(null)} />}
        </>
      )}
      <ConfirmDialog
        open={Boolean(deletingInvoice)}
        onOpenChange={(o) => !o && setDeletingInvoice(null)}
        title={`حذف الفاتورة #${deletingInvoice?.invoice_no ?? ""} بالكامل؟`}
        description="سيتم حذف الفاتورة وسجلها في الوردية والمرتجعات وحركات المخزن المرتبطة بها نهائياً، مع إعادة الكميات المباعة للمخزون."
        confirmLabel="نعم، احذف نهائياً"
        tone="danger"
        onConfirm={() => {
          if (!deletingInvoice) return;
          const res = deleteMockInvoiceCompletely(deletingInvoice.id);
          if (res.ok) {
            void qc.invalidateQueries({ queryKey: ["invoices"] });
            void qc.invalidateQueries({ queryKey: ["products"] });
            void qc.invalidateQueries({ queryKey: ["inventory-movements"] });
            void qc.invalidateQueries({ queryKey: ["financial-report"] });
            void qc.invalidateQueries({ queryKey: ["today-sales"] });
            void qc.invalidateQueries({ queryKey: ["pos-shift"] });
            void qc.invalidateQueries({ queryKey: ["shift-sales"] });
            void qc.invalidateQueries({ queryKey: ["returns"] });
            toast.success(
              `تم حذف الفاتورة #${deletingInvoice.invoice_no} بالكامل واسترجاع ${res.restoredItems} أصناف للمخزون`,
            );
          } else {
            toast.error("تعذر حذف الفاتورة");
          }
          setDeletingInvoice(null);
        }}
      />
      {selectedTreasuryReceipt && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) {
              setSelectedTreasuryReceipt(null);
              setPrintingTreasuryReceipt(false);
            }
          }}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>
                إيصال عملية <span className="num" dir="ltr">{selectedTreasuryReceipt.receiptNo}</span>
              </DialogTitle>
              <DialogDescription>
                {selectedTreasuryReceipt.title} · {formatDateTime(selectedTreasuryReceipt.createdAt)}
              </DialogDescription>
            </DialogHeader>
            <div className="max-h-[60vh] overflow-y-auto rounded-lg border border-border p-3">
              <TreasuryReceipt data={selectedTreasuryReceipt} />
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => {
                  setSelectedTreasuryReceipt(null);
                  setPrintingTreasuryReceipt(false);
                }}
              >
                إغلاق
              </Button>
              <Button
                onClick={() => {
                  setPrintingTreasuryReceipt(true);
                  window.setTimeout(() => window.print(), 50);
                }}
              >
                <ReceiptIcon className="size-4" />
                طباعة الإيصال
              </Button>
            </DialogFooter>
            {printingTreasuryReceipt && (
              <PrintableTreasuryReceipt data={selectedTreasuryReceipt} />
            )}
          </DialogContent>
        </Dialog>
      )}
      <ConfirmDialog
        open={resetAllOpen}
        onOpenChange={setResetAllOpen}
        title="تصفير جميع الفواتير نهائياً؟"
        description="سيتم حذف كل الفواتير المسجلة ومبيعات الورديات والمرتجعات وحركات المخزن المرتبطة بها بالكامل. هذا الإجراء متاح للمالك فقط ولا يمكن التراجع عنه."
        confirmLabel="نعم، صفّر جميع الفواتير"
        tone="danger"
        onConfirm={() => {
          const res = resetAllMockInvoices();
          void qc.invalidateQueries({ queryKey: ["invoices"] });
          void qc.invalidateQueries({ queryKey: ["financial-report"] });
          void qc.invalidateQueries({ queryKey: ["today-sales"] });
          void qc.invalidateQueries({ queryKey: ["pos-shift"] });
          void qc.invalidateQueries({ queryKey: ["shift-sales"] });
          void qc.invalidateQueries({ queryKey: ["returns"] });
          void qc.invalidateQueries({ queryKey: ["inventory-movements"] });
          toast.success(`تم تصفير جميع الفواتير (${res.clearedInvoices} فاتورة)`);
          setResetAllOpen(false);
        }}
      />
    </div>
  );
}
