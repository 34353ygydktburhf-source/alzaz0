import { ShiftReportDialog } from "@/components/invoices/shift-report-dialog";
import { deleteShiftReport, getShiftReports, type ShiftReport } from "@/lib/shift-reports";
import { deleteTreasuryEvent, getTreasuryEvents, TREASURY_ACCOUNT_LABEL, type TreasuryEvent, type TreasuryEventKind } from "@/lib/treasury";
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
import { Field } from "@/components/app/field";
import { MetricInfo } from "@/components/app/metric-info";
import { Money } from "@/components/app/money";
import { PageHeader } from "@/components/app/page-header";
import { SearchField } from "@/components/app/search-field";
import { StatCard } from "@/components/app/stat-card";
import { InvoiceStatusBadge, PaymentBadge } from "@/components/sales/invoice-badges";
import { InvoiceDetailsDialog } from "@/components/sales/invoice-details";
import { Button } from "@/components/ui/button";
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

const KIND_LABEL: Record<TreasuryEventKind, string> = {
  wallet_withdraw: "سحب كاش من المحفظة",
  wallet_deposit: "تحويل / إيداع لعميل",
  machine_tx: "معاملة مكنة",
  fund_machine: "تغذية المكنة من الدرج",
  expense: "مصروف",
  deposit: "إيداع",
  withdraw: "سحب",
};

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

  const [viewTab, setViewTab] = useState<"sales" | "treasury" | "shifts">("sales");
  const [treasuryVersion, setTreasuryVersion] = useState(0);
  const [deletingTreasury, setDeletingTreasury] = useState<TreasuryEvent | null>(null);
  const [shiftReportsVersion, setShiftReportsVersion] = useState(0);
  const [openShiftReport, setOpenShiftReport] = useState<ShiftReport | null>(null);
  const [deletingShiftReport, setDeletingShiftReport] = useState<ShiftReport | null>(null);
  const shiftReports = useMemo(() => {
    void shiftReportsVersion;
    return getShiftReports();
  }, [shiftReportsVersion]);
  const treasuryEvents = useMemo(() => {
    void treasuryVersion;
    return getTreasuryEvents();
  }, [treasuryVersion]);
  const combinedRows = useMemo(() => {
    const qNorm = q.trim().toLowerCase();
    const matchingTreasury =
      method === "all"
        ? treasuryEvents.filter((ev) => {
            if (!qNorm) return true;
            const hay = `${KIND_LABEL[ev.kind] ?? ev.kind} ${TREASURY_ACCOUNT_LABEL[ev.source] ?? ev.source} ${ev.note ?? ""} ${ev.amount}`.toLowerCase();
            return hay.includes(qNorm);
          })
        : [];
    const matchingShifts =
      method === "all"
        ? shiftReports.filter((sr) => {
            if (!qNorm) return true;
            const hay = `تقفيل وردية ${sr.reportNo} ${sr.cashierName} ${sr.notes ?? ""} ${sr.countedCash}`.toLowerCase();
            return hay.includes(qNorm);
          })
        : [];
    const items: Array<
      | { type: "invoice"; created_at: string; data: (typeof filtered)[number] }
      | { type: "treasury"; created_at: string; data: TreasuryEvent }
      | { type: "shift"; created_at: string; data: ShiftReport }
    > = [
      ...filtered.map((data) => ({ type: "invoice" as const, created_at: data.created_at, data })),
      ...matchingTreasury.map((data) => ({ type: "treasury" as const, created_at: data.created_at, data })),
      ...matchingShifts.map((data) => ({ type: "shift" as const, created_at: data.closedAt, data })),
    ];
    items.sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
    return items;
  }, [filtered, treasuryEvents, shiftReports, q, method]);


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
          عمليات المحفظة والمكنة ({treasuryEvents.length})
        </button>
        <button
          type="button"
          onClick={() => setViewTab("shifts")}
          className={`h-8 rounded-lg px-3.5 text-xs font-bold transition-all cursor-pointer ${
            viewTab === "shifts"
              ? "bg-background text-foreground shadow-sm border border-border/60"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          تقارير الورديات ({shiftReports.length})
        </button>
      </div>

      {viewTab === "shifts" ? (
        <div className="surface-card overflow-hidden">
          {shiftReports.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              لا توجد تقارير تقفيل ورديات محفوظة بعد — عند إغلاق أي وردية ستظهر هنا تلقائياً.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>رقم التقرير</TableHead>
                  <TableHead>المسؤول</TableHead>
                  <TableHead>تاريخ الإغلاق</TableHead>
                  <TableHead>المبيعات</TableHead>
                  <TableHead>الفعلي بالدرج</TableHead>
                  <TableHead>الفرق</TableHead>
                  <TableHead className="sticky left-0 z-10 border-r border-border/50 bg-card/95 text-center backdrop-blur-sm whitespace-nowrap">إجراءات</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shiftReports.map((sr) => {
                  const exact = Math.abs(sr.difference) < 0.01;
                  const short = sr.difference < -0.01;
                  return (
                    <TableRow key={sr.id} className="bg-primary/5 hover:bg-primary/10">
                      <TableCell className="font-bold whitespace-nowrap">
                        تقفيل #{sr.reportNo}
                      </TableCell>
                      <TableCell className="text-xs font-semibold">{sr.cashierName}</TableCell>
                      <TableCell className="num text-xs whitespace-nowrap">
                        {formatDateTime(sr.closedAt)}
                      </TableCell>
                      <TableCell className="num font-bold text-primary whitespace-nowrap">
                        <Money value={sr.salesTotal} />
                      </TableCell>
                      <TableCell className="num font-bold whitespace-nowrap">
                        <Money value={sr.countedCash} />
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            exact
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                              : short
                                ? "bg-destructive/15 text-destructive"
                                : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                          }`}
                        >
                          {exact ? "مطابق" : short ? `عجز ${formatNumber(Math.abs(sr.difference))}` : `زيادة ${formatNumber(sr.difference)}`}
                        </span>
                      </TableCell>
                      <TableCell className="sticky left-0 z-10 border-r border-border/50 bg-card/95 text-center backdrop-blur-sm whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            title="عرض ملخص الوردية"
                            onClick={() => setOpenShiftReport(sr)}
                          >
                            <Eye className="size-4" />
                          </Button>
                          {isManager && (
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              title="حذف تقرير الوردية"
                              className="text-destructive/70 hover:text-destructive hover:bg-destructive/10"
                              onClick={() => setDeletingShiftReport(sr)}
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </div>
      ) : viewTab === "treasury" ? (
        <div className="surface-card overflow-hidden">
          {treasuryEvents.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              لا توجد عمليات محفظة أو مكنة مسجلة بعد.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>نوع العملية</TableHead>
                  <TableHead>الحساب</TableHead>
                  <TableHead>المبلغ</TableHead>
                  <TableHead>العمولة</TableHead>
                  <TableHead>ملاحظة</TableHead>
                  <TableHead>التوقيت</TableHead>
                  <TableHead className="sticky left-0 z-10 border-r border-border/50 bg-card/95 text-center backdrop-blur-sm whitespace-nowrap">تراجع</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {treasuryEvents.map((ev) => (
                  <TableRow key={ev.id}>
                    <TableCell className="font-bold text-xs">{KIND_LABEL[ev.kind] ?? ev.kind}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {TREASURY_ACCOUNT_LABEL[ev.source] ?? ev.source}
                    </TableCell>
                    <TableCell className="num font-bold">
                      <Money value={ev.amount} />
                    </TableCell>
                    <TableCell className="num text-success font-semibold">
                      <Money value={ev.fee} />
                    </TableCell>
                    <TableCell className="text-xs">{ev.note || "—"}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatDateTime(ev.created_at)}
                    </TableCell>
                    <TableCell className="sticky left-0 z-10 border-r border-border/50 bg-card/95 text-center backdrop-blur-sm whitespace-nowrap">
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        title="التراجع عن العملية وحذفها"
                        aria-label="التراجع عن العملية وحذفها"
                        className="text-destructive/70 hover:text-destructive hover:bg-destructive/10"
                        onClick={() => setDeletingTreasury(ev)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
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
          info={
            <MetricInfo
              title="صافي المبيعات"
              description="إجمالي قيمة الفواتير في الفترة المختارة بعد خصم قيمة المرتجعات."
              formula="إجمالي الفواتير − إجمالي المرتجعات"
            />
          }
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

        {combinedRows.length === 0 ? (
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
                  <TableHead className="sticky left-0 z-10 border-r border-border/50 bg-card/95 text-center backdrop-blur-sm whitespace-nowrap">إجراءات</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {combinedRows.map((row) => {
                  if (row.type === "shift") {
                    const sr = row.data;
                    const exact = Math.abs(sr.difference) < 0.01;
                    const short = sr.difference < -0.01;
                    return (
                      <TableRow
                        key={`sr-${sr.id}`}
                        className="cursor-pointer bg-primary/5 hover:bg-primary/10"
                        onClick={() => setOpenShiftReport(sr)}
                      >
                        <TableCell className="whitespace-nowrap">
                          <span className="inline-flex items-center rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-bold text-primary">
                            تقفيل وردية #{sr.reportNo}
                          </span>
                        </TableCell>
                        <TableCell className="num whitespace-nowrap">
                          {formatDateTime(sr.closedAt)}
                        </TableCell>
                        <TableCell className="text-xs font-semibold">
                          {sr.cashierName} ({sr.salesCount} فاتورة)
                        </TableCell>
                        {isManager && <TableCell className="text-xs">{sr.cashierName}</TableCell>}
                        <TableCell className="text-xs font-semibold text-primary">
                          ملخص الوردية
                        </TableCell>
                        <TableCell className="font-black text-primary whitespace-nowrap">
                          <Money value={sr.countedCash} />
                        </TableCell>
                        <TableCell className="text-muted-foreground">—</TableCell>
                        <TableCell>
                          <span
                            className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold whitespace-nowrap ${
                              exact
                                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                : short
                                  ? "bg-destructive/15 text-destructive"
                                  : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                            }`}
                          >
                            {exact ? "مطابق" : short ? `عجز ${formatNumber(Math.abs(sr.difference))}` : `زيادة ${formatNumber(sr.difference)}`}
                          </span>
                        </TableCell>
                        <TableCell className="sticky left-0 z-10 border-r border-border/50 bg-card/95 backdrop-blur-sm whitespace-nowrap">
                          <div className="flex items-center justify-center gap-1">
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              title="عرض ملخص الوردية"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenShiftReport(sr);
                              }}
                            >
                              <Eye className="size-4" />
                            </Button>
                            {isManager && (
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                title="حذف تقرير الوردية"
                                className="text-destructive/70 hover:text-destructive hover:bg-destructive/10"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDeletingShiftReport(sr);
                                }}
                              >
                                <Trash2 className="size-4" />
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  }
                  if (row.type === "treasury") {
                    const ev = row.data;
                    return (
                      <TableRow key={`tre-${ev.id}`} className="bg-muted/20 hover:bg-muted/35">
                        <TableCell className="whitespace-nowrap">
                          <span className="inline-flex items-center rounded-md border border-border bg-background px-2 py-0.5 text-[11px] font-bold text-foreground">
                            {TREASURY_ACCOUNT_LABEL[ev.source] ?? ev.source}
                          </span>
                        </TableCell>
                        <TableCell className="num whitespace-nowrap">
                          {formatDateTime(ev.created_at)}
                        </TableCell>
                        <TableCell className="text-xs font-medium">
                          {ev.note || (KIND_LABEL[ev.kind] ?? ev.kind)}
                        </TableCell>
                        {isManager && <TableCell className="text-muted-foreground">—</TableCell>}
                        <TableCell className="text-xs font-semibold">
                          {KIND_LABEL[ev.kind] ?? ev.kind}
                        </TableCell>
                        <TableCell className="font-black text-primary whitespace-nowrap">
                          <div className="flex flex-col leading-tight">
                            <Money value={ev.amount} />
                            {ev.fee > 0 && (
                              <span className="text-[10px] font-semibold text-success">
                                + عمولة <Money value={ev.fee} />
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-muted-foreground">—</TableCell>
                        <TableCell>
                          <span className="inline-flex items-center rounded-full border border-border bg-background px-2 py-0.5 text-[10px] font-semibold text-muted-foreground whitespace-nowrap">
                            حذف فقط (بدون مرتجع)
                          </span>
                        </TableCell>
                        <TableCell className="sticky left-0 z-10 border-r border-border/50 bg-card/95 backdrop-blur-sm whitespace-nowrap">
                          <div className="flex items-center justify-center gap-1">
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              title="التراجع عن العملية وحذفها"
                              aria-label="التراجع عن العملية وحذفها"
                              className="text-destructive/70 hover:text-destructive hover:bg-destructive/10"
                              onClick={() => setDeletingTreasury(ev)}
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  }
                  const i = row.data;
                  return (
                  <TableRow
                    key={i.id}
                    className="cursor-pointer hover:bg-surface-subtle/60"
                    onClick={() => setOpen(i.invoice_no)}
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
                    <TableCell className="sticky left-0 z-10 border-r border-border/50 bg-card/95 backdrop-blur-sm whitespace-nowrap">
                      <div className="flex items-center justify-center gap-1">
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
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>
      {open !== null && <InvoiceDetailsDialog invoiceNo={open} onClose={() => setOpen(null)} />}
        </>
      )}
      <ShiftReportDialog report={openShiftReport} onClose={() => setOpenShiftReport(null)} />

      <ConfirmDialog
        open={Boolean(deletingShiftReport)}
        onOpenChange={(open) => !open && setDeletingShiftReport(null)}
        title={`حذف تقرير تقفيل الوردية #${deletingShiftReport?.reportNo ?? ""}؟`}
        description="سيتم حذف سجل ملخص الوردية من قائمة الفواتير فقط (لن تتأثر فواتير المبيعات أو الأرصدة)."
        confirmLabel="نعم، احذف التقرير"
        tone="danger"
        onConfirm={() => {
          if (!deletingShiftReport) return;
          const ok = deleteShiftReport(deletingShiftReport.id);
          if (ok) {
            setShiftReportsVersion((v) => v + 1);
            toast.success("تم حذف تقرير الوردية");
          }
          setDeletingShiftReport(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(deletingTreasury)}
        onOpenChange={(open) => !open && setDeletingTreasury(null)}
        title="التراجع عن عملية المحفظة / المكنة؟"
        description={
          deletingTreasury
            ? `سيتم حذف عملية "${KIND_LABEL[deletingTreasury.kind] ?? deletingTreasury.kind}" بمبلغ ${formatNumber(deletingTreasury.amount)} ج.م وعكس تأثيرها على رصيد الدرج والمحفظة والمكنة والتقارير فوراً.`
            : ""
        }
        confirmLabel="نعم، تراجع واحذف"
        tone="danger"
        onConfirm={() => {
          if (!deletingTreasury) return;
          const ok = deleteTreasuryEvent(deletingTreasury.id);
          if (ok) {
            setTreasuryVersion((v) => v + 1);
            void qc.invalidateQueries();
            toast.success("تم التراجع عن العملية وحذفها وتحديث الأرصدة");
          } else {
            toast.error("تعذر العثور على العملية");
          }
          setDeletingTreasury(null);
        }}
      />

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
