import { getTreasuryEvents, voidTreasuryEvent, TREASURY_ACCOUNT_LABEL, type TreasuryEvent, type TreasuryEventKind } from "@/lib/treasury";
import { runLocalStoreTransaction, saveExportedFile } from "@/lib/desktop-bridge";
import { useQueryClient } from "@tanstack/react-query";
import { getStoredMockUser } from "@/lib/mock-auth";
import { deleteMockInvoiceCompletely, getMockCancelledInvoices, resetAllMockInvoices } from "@/lib/mock-data";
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

import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { EmptyState } from "@/components/app/empty-state";
import { Field } from "@/components/app/field";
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

  const [viewTab, setViewTab] = useState<"sales" | "treasury" | "cancelled">("sales");
  const [treasuryVersion, setTreasuryVersion] = useState(0);
  const [cancelledVersion, setCancelledVersion] = useState(0);
  const [deletingTreasury, setDeletingTreasury] = useState<TreasuryEvent | null>(null);
  const treasuryEvents = useMemo(() => getTreasuryEvents(), [treasuryVersion]);
  const cancelledInvoices = useMemo(() => getMockCancelledInvoices(), [cancelledVersion]);
  const combinedRows = useMemo(() => {
    const qNorm = q.trim().toLowerCase();
    const matchingTreasury =
      method === "all"
        ? treasuryEvents.filter((ev) => {
            if (!qNorm) return true;
            const hay = `${ev.receiptNo ?? ""} ${KIND_LABEL[ev.kind] ?? ev.kind} ${TREASURY_ACCOUNT_LABEL[ev.source] ?? ev.source} ${ev.note ?? ""} ${ev.amount}`.toLowerCase();
            return hay.includes(qNorm);
          })
        : [];
    const items: Array<
      | { type: "invoice"; created_at: string; data: (typeof filtered)[number] }
      | { type: "treasury"; created_at: string; data: TreasuryEvent }
    > = [
      ...filtered.map((data) => ({ type: "invoice" as const, created_at: data.created_at, data })),
      ...matchingTreasury.map((data) => ({ type: "treasury" as const, created_at: data.created_at, data })),
    ];
    items.sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
    return items;
  }, [filtered, treasuryEvents, q, method]);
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
                title="إلغاء جميع الفواتير النشطة مع حفظ سجل مراجعة (للمالك فقط)"
              >
                <Trash2 className="size-3.5" />
                <span>إلغاء جميع الفواتير النشطة</span>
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
        {isManager && getStoredMockUser() && (
          <button
            type="button"
            onClick={() => setViewTab("cancelled")}
            className={`h-8 rounded-lg px-3.5 text-xs font-bold transition-all cursor-pointer ${
              viewTab === "cancelled"
                ? "bg-background text-foreground shadow-sm border border-border/60"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            سجل الفواتير الملغاة ({cancelledInvoices.length})
          </button>
        )}
      </div>

      {viewTab === "treasury" ? (
        <div className="surface-card overflow-hidden">
          {treasuryEvents.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              لا توجد عمليات محفظة أو مكنة مسجلة بعد.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>رقم الإيصال</TableHead>
                  <TableHead>نوع العملية</TableHead>
                  <TableHead>الحساب</TableHead>
                  <TableHead>الكاشير</TableHead>
                  <TableHead>المبلغ</TableHead>
                  <TableHead>العمولة</TableHead>
                  <TableHead>ملاحظة</TableHead>
                  <TableHead>التوقيت</TableHead>
                  <TableHead>الحالة</TableHead>
                  <TableHead className="text-center">إجراء</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {treasuryEvents.map((ev) => (
                  <TableRow key={ev.id} className={ev.voided_at ? "opacity-65" : undefined}>
                    <TableCell className="font-mono text-xs font-bold num">{ev.receiptNo ?? "—"}</TableCell>
                    <TableCell className="font-bold text-xs">{KIND_LABEL[ev.kind] ?? ev.kind}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {TREASURY_ACCOUNT_LABEL[ev.source] ?? ev.source}
                    </TableCell>
                    <TableCell className="text-xs">{ev.cashierName || "—"}</TableCell>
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
                    <TableCell className="text-xs">
                      {ev.voided_at ? (
                        <span className="font-bold text-destructive">ملغاة</span>
                      ) : (
                        <span className="font-semibold text-success">سارية</span>
                      )}
                    </TableCell>
                    <TableCell className="text-center">
                      {!ev.voided_at && !["expense", "deposit"].includes(ev.kind) ? (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          title="إلغاء الحركة مع الاحتفاظ بسجلها"
                          aria-label="إلغاء الحركة مع الاحتفاظ بسجلها"
                          className="text-destructive/70 hover:text-destructive hover:bg-destructive/10"
                          onClick={() => setDeletingTreasury(ev)}
                        >
                          <Undo2 className="size-4" />
                        </Button>
                      ) : (
                        <span className="text-[10px] text-muted-foreground">
                          {["expense", "deposit"].includes(ev.kind) ? "راجع سجل المصروفات" : "—"}
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      ) : viewTab === "cancelled" ? (
        <div className="surface-card overflow-hidden">
          {cancelledInvoices.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              لا توجد فواتير ملغاة محفوظة في سجل المراجعة.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>رقم الفاتورة</TableHead>
                  <TableHead>تاريخ الفاتورة</TableHead>
                  <TableHead>العميل</TableHead>
                  <TableHead>الإجمالي</TableHead>
                  <TableHead>الكاشير</TableHead>
                  <TableHead>تاريخ الإلغاء</TableHead>
                  <TableHead>ألغيت بواسطة</TableHead>
                  <TableHead>سبب الإلغاء</TableHead>
                  <TableHead>حالة الأرشفة</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {cancelledInvoices.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell className="font-mono font-bold num">#{entry.invoice.sale.invoice_no}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatDateTime(entry.invoice.sale.created_at)}
                    </TableCell>
                    <TableCell className="text-xs">{entry.invoice.sale.customer_name || "عميل نقدي"}</TableCell>
                    <TableCell className="font-bold num"><Money value={entry.invoice.sale.total} /></TableCell>
                    <TableCell className="text-xs">{entry.invoice.sale.cashier_name || "—"}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{formatDateTime(entry.cancelledAt)}</TableCell>
                    <TableCell className="text-xs">{entry.cancelledBy}</TableCell>
                    <TableCell className="text-xs">{entry.reason}</TableCell>
                    <TableCell className="text-xs font-semibold">{entry.status === "cancelled" ? "مكتملة" : "تحتاج مراجعة"}</TableCell>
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
          info={{
            summary: "عدد فواتير البيع التي تطابق فترة البحث والفلاتر المحددة.",
            formula: "عدد الفواتير = عدد سجلات البيع المطابقة للبحث والفترة وطريقة الدفع والحالة والكاشير.",
            details: ["كل فاتورة تُحسب مرة واحدة.", "لا يُحتسب المرتجع كفاتورة بيع جديدة."],
          }}
        />
        <StatCard
          label="صافي المبيعات"
          value={<Money value={round2(gross - refunded)} />}
          icon={Wallet}
          tone="success"
          info={{
            summary: "قيمة الفواتير المعروضة بعد طرح إجمالي ما تم رده للعملاء عنها.",
            formula: "صافي المبيعات = إجمالي الفواتير الظاهرة − إجمالي المرتجعات الظاهرة.",
            example: "إجمالي فواتير 2,000 جنيه − مرتجعات 250 جنيهًا = صافي 1,750 جنيهًا.",
          }}
        />
        <StatCard
          label="المرتجعات"
          value={<Money value={refunded} />}
          icon={RotateCcw}
          tone="warning"
          info={{
            summary: "إجمالي المبالغ المستردة للعميل في الفواتير المطابقة للفلاتر الحالية.",
            formula: "إجمالي المرتجعات = مجموع قيمة سجلات المرتجع المرتبطة بالفواتير المعروضة.",
            details: ["هذا مؤشر لقيمة المبالغ المستردة، وليس عدد المنتجات المرتجعة.", "تغيير الفترة أو الفلاتر يغيّر قيمة المؤشر."],
          }}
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
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {combinedRows.map((row) => {
                  if (row.type === "treasury") {
                    const ev = row.data;
                    return (
                      <TableRow key={`tre-${ev.id}`} className="bg-muted/20 hover:bg-muted/35">
                        <TableCell className="whitespace-nowrap">
                          <span className="inline-flex items-center rounded-md border border-border bg-background px-2 py-0.5 text-[11px] font-mono font-bold text-foreground">
                            {ev.receiptNo ?? "—"}
                          </span>
                        </TableCell>
                        <TableCell className="num whitespace-nowrap">
                          {formatDateTime(ev.created_at)}
                        </TableCell>
                        <TableCell className="text-xs font-medium">
                          {ev.note || (KIND_LABEL[ev.kind] ?? ev.kind)}
                        </TableCell>
                        {isManager && <TableCell className="text-xs">{ev.cashierName || "—"}</TableCell>}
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
                          <span className="inline-flex items-center rounded-full border border-border bg-background px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap">
                            {ev.voided_at ? "ملغاة" : "سارية"}
                          </span>
                        </TableCell>
                        <TableCell>
                          {!ev.voided_at && !["expense", "deposit"].includes(ev.kind) ? (
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              title="إلغاء الحركة مع الاحتفاظ بسجلها"
                              aria-label="إلغاء الحركة مع الاحتفاظ بسجلها"
                              className="text-destructive/70 hover:text-destructive hover:bg-destructive/10"
                              onClick={() => setDeletingTreasury(ev)}
                            >
                              <Undo2 className="size-4" />
                            </Button>
                          ) : (
                            <span className="text-[10px] text-muted-foreground">—</span>
                          )}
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
                            aria-label={`إلغاء الفاتورة ${i.invoice_no}`}
                            title="إلغاء الفاتورة مع الاحتفاظ بنسخة مراجعة"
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
      <ConfirmDialog
        open={Boolean(deletingTreasury)}
        onOpenChange={(open) => !open && setDeletingTreasury(null)}
        title="إلغاء الحركة مع الاحتفاظ بسجلها؟"
        description={
          deletingTreasury
            ? `سيتم تعليم الإيصال ${deletingTreasury.receiptNo ?? ""} كملغى مع الاحتفاظ بتفاصيله في السجل، واستبعاد أثره من رصيد الوردية والتقارير. لن يُمحى الإيصال الأصلي.`
            : ""
        }
        confirmLabel="تأكيد الإلغاء"
        tone="danger"
        onConfirm={() => {
          if (!deletingTreasury) return;
          const ok = voidTreasuryEvent(
            deletingTreasury.id,
            "إلغاء من سجل حركات الخزينة",
            staff?.fullName ?? "إدارة النظام",
          );
          if (ok) {
            setTreasuryVersion((v) => v + 1);
            void qc.invalidateQueries();
            toast.success(`تم إلغاء الإيصال ${deletingTreasury.receiptNo ?? ""} مع الاحتفاظ بسجله`);
          } else {
            toast.error("تعذر إلغاء الحركة؛ ربما أُلغيت بالفعل");
          }
          setDeletingTreasury(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(deletingInvoice)}
        onOpenChange={(o) => !o && setDeletingInvoice(null)}
        title={`إلغاء الفاتورة #${deletingInvoice?.invoice_no ?? ""}؟`}
        description="سيتم حفظ نسخة مراجعة كاملة من الفاتورة وبياناتها، ثم إلغاء سجلها النشط وعكس الكميات المتبقية والمرتجعات التالفة إلى المخزون. الفواتير القديمة التي لا تحتوي تفاصيل أصناف تُحفظ دون تخمين كميات غير معروفة."
        confirmLabel="تأكيد الإلغاء"
        tone="danger"
        onConfirm={async () => {
          if (!deletingInvoice) return;
          try {
            const res = await runLocalStoreTransaction(() => {
              const value = deleteMockInvoiceCompletely(
                deletingInvoice.id,
                staff?.fullName ?? "إدارة النظام",
                "إلغاء من شاشة الفواتير",
              );
              if (!value.ok) throw new Error("تعذر إلغاء الفاتورة أو حفظ سجل المراجعة");
              return value;
            });
            setCancelledVersion((version) => version + 1);
            void qc.invalidateQueries({ queryKey: ["invoices"] });
            void qc.invalidateQueries({ queryKey: ["products"] });
            void qc.invalidateQueries({ queryKey: ["inventory-movements"] });
            void qc.invalidateQueries({ queryKey: ["financial-report"] });
            void qc.invalidateQueries({ queryKey: ["today-sales"] });
            void qc.invalidateQueries({ queryKey: ["pos-shift"] });
            void qc.invalidateQueries({ queryKey: ["shift-sales"] });
            void qc.invalidateQueries({ queryKey: ["returns"] });
            toast.success(
              `تم إلغاء الفاتورة #${deletingInvoice.invoice_no} مع حفظ سجلها واسترجاع ${res.restoredItems} أصناف للمخزون`,
            );
          } catch (error) {
            toast.error(error instanceof Error ? error.message : "تعذر اعتماد إلغاء الفاتورة");
          } finally {
            setDeletingInvoice(null);
          }
        }}
      />
      <ConfirmDialog
        open={resetAllOpen}
        onOpenChange={setResetAllOpen}
        title="إلغاء جميع الفواتير النشطة؟"
        description="سيتم إلغاء كل الفواتير النشطة وعكس آثار المخزون، مع الاحتفاظ بنسخ مراجعة داخل سجل الفواتير الملغاة. هذا الإجراء متاح للمالك فقط."
        confirmLabel="نعم، ألغِ جميع الفواتير"
        tone="danger"
        onConfirm={async () => {
          try {
            const res = await runLocalStoreTransaction(() => {
              const value = resetAllMockInvoices(staff?.fullName ?? "إدارة النظام");
              if (value.failedInvoices > 0) {
                throw new Error("تعذر حفظ سجل مراجعة إحدى الفواتير؛ لم يتم اعتماد أي إلغاء.");
              }
              return value;
            });
            setCancelledVersion((version) => version + 1);
            void qc.invalidateQueries({ queryKey: ["invoices"] });
            void qc.invalidateQueries({ queryKey: ["financial-report"] });
            void qc.invalidateQueries({ queryKey: ["today-sales"] });
            void qc.invalidateQueries({ queryKey: ["pos-shift"] });
            void qc.invalidateQueries({ queryKey: ["shift-sales"] });
            void qc.invalidateQueries({ queryKey: ["returns"] });
            void qc.invalidateQueries({ queryKey: ["inventory-movements"] });
            toast.success(`تم إلغاء جميع الفواتير النشطة وحفظ ${res.clearedInvoices} سجل مراجعة.`);
          } catch (error) {
            toast.error(error instanceof Error ? error.message : "تعذر اعتماد إلغاء جميع الفواتير");
          } finally {
            setResetAllOpen(false);
          }
        }}
      />
    </div>
  );
}
