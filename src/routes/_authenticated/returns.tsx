import { isDefectReason } from "@/lib/damaged-goods";
import { runLocalStoreTransaction } from "@/lib/desktop-bridge";
import { getStoredMockUser } from "@/lib/mock-auth";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import {
  ArrowLeftRight,
  Check,
  Copy,
  LockKeyhole,
  Minus,
  PackageCheck,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Search,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { EmptyState } from "@/components/app/empty-state";
import { Field } from "@/components/app/field";
import { Money } from "@/components/app/money";
import { PageHeader } from "@/components/app/page-header";
import { PrintPortal, ReturnReceipt, type ReturnReceiptData } from "@/components/pos/receipt";
import { InvoiceStatusBadge, PaymentBadge } from "@/components/sales/invoice-badges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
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
import { errorMessage, productsQuery, type Product } from "@/lib/catalog";
import { formatDateTime, formatNumber } from "@/lib/format";
import {
  PAYMENT_LABELS,
  round2,
  searchProducts,
  type CartLine,
  type PaymentMethod,
} from "@/lib/pos";
import { completeSale, openShiftQuery } from "@/lib/pos-data";
import { deleteMockReturn, getMockCancelledReturns } from "@/lib/mock-data";
import { resolveProductIcon } from "@/lib/product-icons";
import {
  invoiceStatus,
  refundDestination,
  remainingQuantity,
  returnDraftError,
  returnDraftTotal,
  returnLineRefund,
  type ReturnDraftLine,
} from "@/lib/sales";
import {
  createReturn,
  defaultInvoiceRange,
  invoiceDetailsQuery,
  invoicesQuery,
  recentReturnsQuery,
  type InvoiceDetails,
  type ReturnRow,
} from "@/lib/sales-data";
import { pageMeta } from "@/lib/seo";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/returns")({
  head: () => ({
    meta: pageMeta("المرتجعات والاستبدال", "استرجاع المنتجات واستبدالها وحساب فرق السعر."),
  }),
  validateSearch: (s: Record<string, unknown>): { invoice?: number } => {
    const n = Number(s["invoice"]);
    return Number.isInteger(n) && n > 0 ? { invoice: n } : {};
  },
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(openShiftQuery),
      context.queryClient.ensureQueryData(recentReturnsQuery),
      context.queryClient.ensureQueryData(currentStaffQuery),
      context.queryClient.ensureQueryData(productsQuery),
    ]),
  component: ReturnsPage,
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

const qty = (n: number) => formatNumber(n, Number.isInteger(n) ? 0 : 2);

function ReturnsPage() {
  const { invoice } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const { data: shift } = useSuspenseQuery(openShiftQuery);
  const { data: recent } = useSuspenseQuery(recentReturnsQuery);
  const { data: recentInvoices = [] } = useQuery(invoicesQuery(defaultInvoiceRange()));
  const { data: staff } = useSuspenseQuery(currentStaffQuery);
  const qc = useQueryClient();
  const canDeleteReturns =
    Boolean(getStoredMockUser()) &&
    (staff?.roles.includes("admin") === true || staff?.roles.includes("manager") === true);
  const [deletingReturn, setDeletingReturn] = useState<ReturnRow | null>(null);
  const [cancelledReturnsVersion, setCancelledReturnsVersion] = useState(0);
  const cancelledReturns = useMemo(() => getMockCancelledReturns(), [cancelledReturnsVersion]);

  const [lookup, setLookup] = useState(invoice ? String(invoice) : "");
  useEffect(() => setLookup(invoice ? String(invoice) : ""), [invoice]);

  const [returnFilter, setReturnFilter] = useState<"all" | "defect" | "normal">("all");
  const filteredRecent = recent.filter((r) => {
    if (returnFilter === "all") return true;
    const isDef = isDefectReason(r.reason ?? "");
    return returnFilter === "defect" ? isDef : !isDef;
  });

  return (
    <div className="page-container space-y-5">
      <PageHeader
        title="المرتجعات والاستبدال"
        description="ابحث برقم الفاتورة أو اختر من أحدث الفواتير لعمل مرتجع جزئي/كلي أو استبدال منتج بآخر."
      />

      {!shift && (
        <Card className="p-4 border-warning/40 bg-warning/5">
          <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-center gap-2 font-bold text-sm">
              <LockKeyhole className="size-5 text-warning shrink-0" aria-hidden />
              افتح وردية أولاً لتتمكن من عمل مرتجع أو استبدال وتحديث درج الكاشير.
            </p>
            <Button asChild size="sm">
              <Link to="/pos">فتح وردية الآن</Link>
            </Button>
          </div>
        </Card>
      )}

      {/* Search by Invoice Number + Quick Pick Recent Invoices */}
      <Card className="p-4 space-y-4">
        <form
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            const n = Number(lookup.replace(/^#/, "").trim());
            if (Number.isInteger(n) && n > 0) void navigate({ search: { invoice: n } });
            else toast.error("اكتب رقم فاتورة صحيح");
          }}
        >
          <Field label="رقم الفاتورة (أو الصق الرقم المنسوخ)" className="sm:w-72">
            <Input
              inputMode="numeric"
              dir="ltr"
              inputSize="lg"
              value={lookup}
              onChange={(e) => setLookup(e.target.value)}
              placeholder="مثال: 1024"
              autoFocus
            />
          </Field>
          <Button type="submit" size="lg" className="gap-2">
            <Search className="size-4" />
            <span>عرض الفاتورة</span>
          </Button>
        </form>

        {/* Quick Pick Recent Invoices */}
        {recentInvoices.length > 0 && (
          <div className="pt-2 border-t border-border/60 space-y-2">
            <span className="text-xs font-bold text-muted-foreground block">
              أحدث الفواتير (اضغط على الفاتورة لفتحها مباشرة):
            </span>
            <div className="flex flex-wrap gap-2">
              {recentInvoices.slice(0, 8).map((inv) => {
                const isActive = invoice === inv.invoice_no;
                return (
                  <button
                    key={inv.id}
                    type="button"
                    onClick={() => void navigate({ search: { invoice: inv.invoice_no } })}
                    className={cn(
                      "flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-bold transition-all cursor-pointer",
                      isActive
                        ? "border-primary bg-primary text-primary-foreground shadow-xs"
                        : "border-border bg-surface-subtle hover:bg-surface hover:border-primary/40 text-foreground",
                    )}
                  >
                    <Receipt className="size-3.5" />
                    <span className="font-mono" dir="ltr">
                      #{inv.invoice_no}
                    </span>
                    <span
                      className={cn(
                        "text-[11px] num",
                        isActive ? "text-primary-foreground/90" : "text-primary",
                      )}
                    >
                      (<Money value={inv.total} />)
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </Card>

      {invoice && (
        <ReturnAndExchangeWorkspace key={invoice} invoiceNo={invoice} canReturn={!!shift} />
      )}

      {/* Recent Returns Table */}
      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-2 space-y-0">
          <CardTitle className="flex items-center gap-2 text-base">
            <RotateCcw className="size-4 text-primary" />
            سجل المرتجعات الأخيرة ({filteredRecent.length})
          </CardTitle>
          <div className="inline-flex rounded-xl border border-border bg-muted/60 p-1 gap-1">
            {(
              [
                { id: "all", label: "الكل" },
                { id: "defect", label: "عيب تصنيع" },
                { id: "normal", label: "مرتجع عادي" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setReturnFilter(f.id)}
                className={`h-7 rounded-lg px-2.5 text-xs font-bold transition-all cursor-pointer ${
                  returnFilter === f.id
                    ? "bg-background text-foreground shadow-sm border border-border/60"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          {recent.length === 0 ? (
            <EmptyState
              icon={RotateCcw}
              title="لا توجد مرتجعات مسجلة بعد"
              description="اختر أي فاتورة من الأعلى للبدء في استرجاع منتج أو استبداله."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>رقم المرتجع</TableHead>
                  <TableHead>الفاتورة</TableHead>
                  <TableHead>التاريخ</TableHead>
                  <TableHead>الكاشير</TableHead>
                  <TableHead>طريقة الرد</TableHead>
                  <TableHead>المبلغ</TableHead>
                  <TableHead>السبب</TableHead>
                  {canDeleteReturns && <TableHead className="text-center">إجراء</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredRecent.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="num font-bold" dir="ltr">
                      #{r.return_no}
                    </TableCell>
                    <TableCell className="num font-semibold" dir="ltr">
                      {r.invoice_no ? (
                        <Link
                          to="/returns"
                          search={{ invoice: r.invoice_no }}
                          className="text-primary hover:underline"
                        >
                          #{r.invoice_no}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="num whitespace-nowrap text-xs text-muted-foreground">
                      {formatDateTime(r.created_at)}
                    </TableCell>
                    <TableCell>{r.cashier_name || "—"}</TableCell>
                    <TableCell>
                      <PaymentBadge method={r.refund_method} />
                    </TableCell>
                    <TableCell className="font-black text-destructive num">
                      <Money value={r.total} />
                    </TableCell>
                    <TableCell className="text-foreground/80">{r.reason || "—"}</TableCell>
                    {canDeleteReturns && (
                      <TableCell className="text-center">
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          className="text-destructive hover:bg-destructive/10"
                          title={`حذف المرتجع #${r.return_no}`}
                          aria-label={`حذف المرتجع #${r.return_no}`}
                          onClick={() => setDeletingReturn(r)}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {canDeleteReturns && cancelledReturns.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">سجل المرتجعات الملغاة ({cancelledReturns.length})</CardTitle>
            <CardDescription>سجل مراجعة يحتفظ ببيانات المرتجع الأصلي ومن ألغاه وتوقيت الإلغاء.</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>رقم المرتجع</TableHead>
                  <TableHead>رقم الفاتورة</TableHead>
                  <TableHead>تاريخ المرتجع</TableHead>
                  <TableHead>المبلغ</TableHead>
                  <TableHead>سبب المرتجع</TableHead>
                  <TableHead>أُلغي بواسطة</TableHead>
                  <TableHead>تاريخ الإلغاء</TableHead>
                  <TableHead>حالة الأرشفة</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {cancelledReturns.map((entry) => {
                  const originalReturn = entry.invoice.returns?.find((item) => item.id === entry.id);
                  return (
                    <TableRow key={entry.id} className="opacity-80">
                      <TableCell className="font-mono font-bold num">#{entry.returnNo}</TableCell>
                      <TableCell className="font-mono num">#{entry.invoiceNo}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDateTime(originalReturn?.created_at ?? entry.cancelledAt)}
                      </TableCell>
                      <TableCell className="font-bold num">
                        <Money value={originalReturn?.total ?? 0} />
                      </TableCell>
                      <TableCell className="text-xs">{originalReturn?.reason || "—"}</TableCell>
                      <TableCell className="text-xs">{entry.cancelledBy}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDateTime(entry.cancelledAt)}
                      </TableCell>
                      <TableCell className="text-xs font-semibold">{entry.status === "cancelled" ? "مكتملة" : "تحتاج مراجعة"}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <ConfirmDialog
        open={Boolean(deletingReturn)}
        onOpenChange={(open) => !open && setDeletingReturn(null)}
        title={`إلغاء المرتجع #${deletingReturn?.return_no ?? ""}؟`}
        description="سيُحفظ سجل مراجعة بكامل بيانات الفاتورة والمرتجع، ثم يُلغى المرتجع من السجل النشط وتُعكس كمياته وأثره المالي. الفاتورة الأصلية ستظل موجودة."
        confirmLabel="تأكيد إلغاء المرتجع"
        tone="danger"
        onConfirm={() => {
          if (!deletingReturn) return;
          const result = deleteMockReturn(deletingReturn.id, staff?.fullName ?? "إدارة النظام");
          if (result.ok) {
            setCancelledReturnsVersion((version) => version + 1);
            void qc.invalidateQueries({ queryKey: ["returns"] });
            void qc.invalidateQueries({ queryKey: ["invoice", result.invoiceNo] });
            void qc.invalidateQueries({ queryKey: ["invoices"] });
            void qc.invalidateQueries({ queryKey: ["products"] });
            void qc.invalidateQueries({ queryKey: ["inventory-movements"] });
            void qc.invalidateQueries({ queryKey: ["financial-report"] });
            void qc.invalidateQueries({ queryKey: ["pos-shift"] });
            toast.success(`تم إلغاء المرتجع #${result.returnNo} وحفظ سجل المراجعة وعكس تأثيره`);
          } else {
            toast.error("تعذر إلغاء المرتجع أو حفظ سجل المراجعة");
          }
          setDeletingReturn(null);
        }}
      />
    </div>
  );
}

/* ================================================================ Return & Exchange Workspace */

function ReturnAndExchangeWorkspace({
  invoiceNo,
  canReturn,
}: {
  invoiceNo: number;
  canReturn: boolean;
}) {
  const { data, error, isPending } = useQuery(invoiceDetailsQuery(invoiceNo));

  if (isPending)
    return (
      <Card className="p-5">
        <Skeleton className="h-32" />
      </Card>
    );
  if (error) {
    return (
      <Card className="p-6">
        <p role="alert" className="text-destructive font-bold">
          {errorMessage(error)}
        </p>
      </Card>
    );
  }
  if (!data) return null;

  return <ReturnFormLoaded data={data} canReturn={canReturn} />;
}

function ReturnFormLoaded({ data, canReturn }: { data: InvoiceDetails; canReturn: boolean }) {
  const qc = useQueryClient();
  const { data: staff } = useSuspenseQuery(currentStaffQuery);
  const { data: products } = useSuspenseQuery(productsQuery);

  const [mode, setMode] = useState<"return" | "exchange">("return");
  const [qtys, setQtys] = useState<Record<string, number>>(() =>
    Object.fromEntries(data.items.map((i) => [i.id, 0])),
  );
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [slip, setSlip] = useState<ReturnReceiptData | null>(null);

  // Exchange state
  const [exchangeSearch, setExchangeSearch] = useState("");
  const [replacementLines, setReplacementLines] = useState<CartLine[]>([]);
  const [exchangeMethod, setExchangeMethod] = useState<PaymentMethod>("cash");

  const draftLines = data.items.map((i) => ({
    ...i,
    return_quantity: qtys[i.id] ?? 0,
  }));
  const draft: ReturnDraftLine[] = data.items.map((i) => ({
    name: i.product_name,
    unitPrice: i.unit_price,
    sold: i.quantity,
    returned: i.returned_quantity,
    quantity: qtys[i.id] ?? 0,
  }));
  const refundTotal = returnDraftTotal(draft, {
    subtotal: data.sale.subtotal,
    total: data.sale.total,
    alreadyRefunded: data.refunded ?? 0,
  });
  const problem = returnDraftError(draft);
  const allReturned =
    data.items.length > 0 &&
    data.items.every((i) => remainingQuantity(i.quantity, i.returned_quantity) === 0);

  const setQty = (id: string, max: number, n: number) =>
    setQtys((q) => ({ ...q, [id]: Math.max(0, Math.min(max, Number.isFinite(n) ? n : 0)) }));

  const replacementTotal = round2(
    replacementLines.reduce((acc, l) => acc + l.price * l.quantity, 0),
  );
  const priceDifference = round2(replacementTotal - refundTotal);

  const filteredCatalog = useMemo(() => {
    const active = products.filter((p) => p.is_active && p.stock > 0);
    return searchProducts(active, exchangeSearch).slice(0, 12);
  }, [products, exchangeSearch]);

  const addReplacement = (p: Product) => {
    setReplacementLines((prev) => {
      const existing = prev.find((l) => l.productId === p.id);
      if (existing) {
        if (existing.quantity >= p.stock) {
          toast.warning(`أقصى كمية متاحة من "${p.name}" هي ${p.stock}`);
          return prev;
        }
        return prev.map((l) => (l.productId === p.id ? { ...l, quantity: l.quantity + 1 } : l));
      }
      return [
        ...prev,
        {
          productId: p.id,
          name: p.name,
          unit: p.unit,
          price: p.price,
          quantity: 1,
          stock: p.stock,
        },
      ];
    });
  };

  // Return Mutation
  const submitReturn = useMutation({
    mutationFn: () => {
      const items = draftLines
        .filter((l) => l.return_quantity > 0)
        .map((l) => ({ sale_item_id: l.id, quantity: l.return_quantity }));
      return createReturn(data.sale.id, items, reason.trim());
    },
    onSuccess: (r) => {
      setConfirm(false);
      toast.success(`تم تسجيل المرتجع #${r.return_no} — تم رد ${formatNumber(r.total)} ج.م`);
      setSlip({
        returnNo: r.return_no,
        invoiceNo: r.invoice_no,
        createdAt: new Date().toISOString(),
        cashierName: staff?.fullName ?? "",
        customerName: data.sale.customer_name,
        method: r.refund_method,
        lines: draftLines
          .filter((l) => l.return_quantity > 0)
          .map((l) => ({
            name: l.product_name,
            quantity: l.return_quantity,
            refund: returnLineRefund(l.unit_price, l.return_quantity, data.sale.subtotal, data.sale.total),
          })),
        total: r.total,
      });
      setQtys(Object.fromEntries(data.items.map((i) => [i.id, 0])));
      setReason("");
      void qc.invalidateQueries({ queryKey: ["invoice", data.sale.invoice_no] });
      void qc.invalidateQueries({ queryKey: ["returns"] });
      void qc.invalidateQueries({ queryKey: ["invoices"] });
      void qc.invalidateQueries({ queryKey: ["products"] });
      void qc.invalidateQueries({ queryKey: ["inventory-movements"] });
      void qc.invalidateQueries({ queryKey: ["pos-shift"] });
      void qc.invalidateQueries({ queryKey: ["financial-report"] });
    },
    onError: (e) => {
      setConfirm(false);
      toast.error(errorMessage(e));
    },
  });

  // Exchange Mutation (Return old item(s) + Complete sale for replacement item(s))
  const submitExchange = useMutation({
    mutationFn: async () => {
      const itemsToReturn = draftLines
        .filter((l) => l.return_quantity > 0)
        .map((l) => ({ sale_item_id: l.id, quantity: l.return_quantity }));
      if (itemsToReturn.length === 0) throw new Error("اختر المنتج المرتجع من الفاتورة أولاً");
      if (replacementLines.length === 0) throw new Error("اختر المنتج البديل الجديد");

      const retRes = await createReturn(
        data.sale.id,
        itemsToReturn,
        reason.trim() || `استبدال بمنتج آخر من فاتورة #${data.sale.invoice_no}`,
      );

      const saleRes = await completeSale({
        lines: replacementLines,
        discount: 0,
        method: exchangeMethod,
        paid: replacementTotal,
        customerId: data.sale.customer_id,
      });

      return { retRes, saleRes };
    },
    onSuccess: ({ retRes, saleRes }) => {
      const diffMsg =
        priceDifference > 0
          ? `تحصيل فرق سعر: ${formatNumber(priceDifference)} ج.م`
          : priceDifference < 0
            ? `رد باقي للعميل: $<Money value={Math.abs(priceDifference)} />`
            : "استبدال متكافئ بدون فرق سعر";

      toast.success(
        `تم الاستبدال بنجاح! (مرتجع #${retRes.return_no} + فاتورة بديل #${saleRes.invoice_no}) — ${diffMsg}`,
      );
      setQtys(Object.fromEntries(data.items.map((i) => [i.id, 0])));
      setReplacementLines([]);
      setReason("");
      void qc.invalidateQueries({ queryKey: ["invoice", data.sale.invoice_no] });
      void qc.invalidateQueries({ queryKey: ["returns"] });
      void qc.invalidateQueries({ queryKey: ["invoices"] });
      void qc.invalidateQueries({ queryKey: ["products"] });
      void qc.invalidateQueries({ queryKey: ["inventory-movements"] });
      void qc.invalidateQueries({ queryKey: ["pos-shift"] });
      void qc.invalidateQueries({ queryKey: ["financial-report"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <>
      <Card className="border-primary/25 shadow-sm">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-border/60 bg-surface-subtle/40">
          <div>
            <div className="flex items-center gap-2">
              <CardTitle>
                فاتورة <span className="num font-mono">#{data.sale.invoice_no}</span>
              </CardTitle>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => {
                  void navigator.clipboard.writeText(String(data.sale.invoice_no));
                  toast.success(`تم نسخ رقم الفاتورة: ${data.sale.invoice_no}`);
                }}
                title="نسخ رقم الفاتورة"
                className="size-7 text-muted-foreground hover:text-primary"
              >
                <Copy className="size-3.5" />
              </Button>
            </div>
            <CardDescription>
              {formatDateTime(data.sale.created_at)} · الكاشير: {data.sale.cashier_name || "—"}
              {data.sale.customer_name ? ` · العميل: ${data.sale.customer_name}` : ""}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <PaymentBadge method={data.sale.payment_method} />
            <InvoiceStatusBadge
              status={invoiceStatus(data.sale.total, data.refunded, data.sale.payment_method)}
            />
          </div>
        </CardHeader>

        <CardContent className="p-5 space-y-5">
          {allReturned ? (
            <EmptyState
              icon={PackageCheck}
              title="هذه الفاتورة مرتجعة بالكامل"
              description="لا توجد كميات متبقية للاسترجاع أو الاستبدال في هذه الفاتورة."
            />
          ) : data.items.length === 0 ? (
            <EmptyState
              icon={Receipt}
              title="لا توجد بنود أصناف محفوظة في هذه الفاتورة"
              description="هذه الفاتورة مسجلة قبل تحديث تفاصيل الأصناف؛ الفواتير الجديدة تظهر بكامل أصنافها."
            />
          ) : (
            <Tabs value={mode} onValueChange={(v) => setMode(v as "return" | "exchange")}>
              <TabsList className="grid w-full sm:w-[400px] grid-cols-2 mb-4">
                <TabsTrigger value="return" className="text-xs font-bold gap-1.5">
                  <RotateCcw className="size-3.5" />
                  مرتجع واسترداد مبلغ
                </TabsTrigger>
                <TabsTrigger value="exchange" className="text-xs font-bold gap-1.5">
                  <ArrowLeftRight className="size-3.5" />
                  استبدال منتج بآخر
                </TabsTrigger>
              </TabsList>

              {/* Step 1: Select items from the invoice (Shared between Return & Exchange) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-foreground">
                    1. حدد الصنف (أو الأصناف) والكمية المراد{" "}
                    {mode === "return" ? "إرجاعها" : "استبدالها"}:
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs text-primary"
                    onClick={() =>
                      setQtys(
                        Object.fromEntries(
                          data.items.map((i) => [
                            i.id,
                            remainingQuantity(i.quantity, i.returned_quantity),
                          ]),
                        ),
                      )
                    }
                  >
                    تحديد الكل
                  </Button>
                </div>

                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>الصنف</TableHead>
                      <TableHead>السعر</TableHead>
                      <TableHead>المباع</TableHead>
                      <TableHead>المتبقي</TableHead>
                      <TableHead>الكمية المرتجعة</TableHead>
                      <TableHead>قيمة المرتجع</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.items.map((i) => {
                      const rem = remainingQuantity(i.quantity, i.returned_quantity);
                      const chosen = qtys[i.id] ?? 0;
                      const lineRefund = returnLineRefund(
                        i.unit_price,
                        chosen,
                        data.sale.subtotal,
                        data.sale.total,
                      );
                      const iconMeta = resolveProductIcon(i.product_name, i.product_id);
                      return (
                        <TableRow key={i.id}>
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
                              <span>{i.product_name}</span>
                            </div>
                          </TableCell>
                          <TableCell>
                            <Money value={i.unit_price} />
                          </TableCell>
                          <TableCell className="num">{qty(i.quantity)}</TableCell>
                          <TableCell className="num font-bold text-primary">{qty(rem)}</TableCell>
                          <TableCell>
                            {rem === 0 ? (
                              <span className="text-xs text-muted-foreground">مُرتجع</span>
                            ) : (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setQty(i.id, rem, chosen - 1)}
                                  className="size-7 rounded-lg border border-border bg-surface flex items-center justify-center hover:bg-surface-subtle"
                                >
                                  <Minus className="size-3" />
                                </button>
                                <Input
                                  type="number"
                                  min="0"
                                  max={rem}
                                  step="any"
                                  className="h-7 w-16 text-center text-xs font-bold"
                                  value={chosen}
                                  onChange={(e) => setQty(i.id, rem, Number(e.target.value))}
                                />
                                <button
                                  type="button"
                                  onClick={() => setQty(i.id, rem, chosen + 1)}
                                  disabled={chosen >= rem}
                                  className="size-7 rounded-lg border border-border bg-surface flex items-center justify-center hover:bg-surface-subtle disabled:opacity-40"
                                >
                                  <Plus className="size-3" />
                                </button>
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="font-bold text-destructive">
                            {chosen > 0 ? <Money value={lineRefund} /> : "—"}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              {/* ── TAB 1: RETURN & REFUND ── */}
              <TabsContent value="return" className="mt-4 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="سبب المرتجع (اختياري)">
                    <Input
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="مثال: مقاس غير مناسب، تالف، رغبة العميل…"
                    />
                                      <label className="mt-2 flex items-center gap-2 cursor-pointer rounded-lg border border-destructive/30 bg-destructive/5 px-2.5 py-1.5 text-[11px] font-bold text-destructive">
                      <input
                        type="checkbox"
                        checked={reason.includes("عيب تصنيع") || reason.includes("تالف") || reason.includes("هالك")}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setReason(reason.trim() ? `${reason.trim()} - عيب تصنيع` : "عيب تصنيع");
                          } else {
                            setReason(
                              reason
                                .replace(/\s*-\s*عيب تصنيع|عيب تصنيع|تالف|هالك/g, "")
                                .trim(),
                            );
                          }
                        }}
                      />
                      <span>عيب تصنيع / تالف (يُضاف للهوالك ولا يعود للمخزون)</span>
                    </label>
                  </Field>
                  <div className="flex items-center justify-between rounded-xl bg-surface-subtle p-4 border border-border">
                    <div>
                      <span className="text-xs text-muted-foreground block">
                        المبلغ المسترد ({refundDestination(data.sale.payment_method)})
                      </span>
                      <span className="text-2xl font-black text-destructive num">
                        <Money value={refundTotal} />
                      </span>
                    </div>
                    <Button
                      size="lg"
                      variant="destructive"
                      disabled={!canReturn || !!problem || submitReturn.isPending}
                      onClick={() => setConfirm(true)}
                      className="gap-1.5 font-bold"
                    >
                      <RotateCcw className="size-4" />
                      <span>تأكيد المرتجع</span>
                    </Button>
                  </div>
                </div>
              </TabsContent>

              {/* ── TAB 2: EXCHANGE PRODUCT ── */}
              <TabsContent value="exchange" className="mt-4 space-y-4">
                <div className="grid gap-4 lg:grid-cols-2">
                  {/* Pick Replacement Product */}
                  <div className="rounded-xl border border-border bg-surface p-4 space-y-3">
                    <span className="text-xs font-bold text-foreground block">
                      2. اختر المنتج البديل الجديد:
                    </span>
                    <div className="relative">
                      <Search className="absolute end-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none" />
                      <Input
                        value={exchangeSearch}
                        onChange={(e) => setExchangeSearch(e.target.value)}
                        placeholder="ابحث بالاسم أو الباركود لإضافة البديل…"
                        className="pe-9 h-9 text-xs"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2 max-h-56 overflow-y-auto scrollbar-thin">
                      {filteredCatalog.map((p) => {
                        const iconMeta = resolveProductIcon(p.name, p.id);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => addReplacement(p)}
                            className="flex items-center gap-2 rounded-xl border border-border bg-surface-subtle/40 p-2 text-start hover:border-primary/50 hover:bg-surface transition cursor-pointer"
                          >
                            <div
                              className={cn(
                                "flex size-8 items-center justify-center rounded-lg border shrink-0",
                                iconMeta.bgClass,
                              )}
                            >
                              {iconMeta.render("size-5")}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-foreground truncate">{p.name}</p>
                              <span className="text-[11px] font-black text-primary num">
                                <Money value={p.price} />
                              </span>
                            </div>
                            <Plus className="size-3.5 text-primary shrink-0" />
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Replacement Summary & Price Difference */}
                  <div className="rounded-xl border border-border bg-surface-subtle/40 p-4 flex flex-col justify-between space-y-4">
                    <div className="space-y-2">
                      <span className="text-xs font-bold text-foreground block">
                        3. سلة الاستبدال وحساب فرق السعر:
                      </span>
                      {replacementLines.length === 0 ? (
                        <p className="text-xs text-muted-foreground py-6 text-center border border-dashed border-border rounded-xl">
                          اضغط على أي منتج من القائمة لإضافته كبديل
                        </p>
                      ) : (
                        <div className="space-y-1.5 max-h-40 overflow-y-auto scrollbar-thin">
                          {replacementLines.map((l) => (
                            <div
                              key={l.productId}
                              className="flex items-center justify-between rounded-lg border border-border bg-surface px-3 py-2 text-xs"
                            >
                              <div>
                                <span className="font-bold text-foreground block">{l.name}</span>
                                <span className="text-[10px] text-muted-foreground num">
                                  {l.quantity} × <Money value={l.price} />
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="font-black text-primary num">
                                  <Money value={l.price * l.quantity} />
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReplacementLines((prev) =>
                                      prev.filter((x) => x.productId !== l.productId),
                                    )
                                  }
                                  className="text-destructive hover:bg-destructive/10 p-1 rounded"
                                >
                                  <Trash2 className="size-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Difference Box */}
                    <div className="space-y-3 pt-3 border-t border-border">
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="rounded-lg bg-surface p-2 border border-border">
                          <span className="text-muted-foreground block text-[10px]">
                            قيمة المرتجع
                          </span>
                          <span className="font-bold text-destructive num">
                            <Money value={refundTotal} />
                          </span>
                        </div>
                        <div className="rounded-lg bg-surface p-2 border border-border">
                          <span className="text-muted-foreground block text-[10px]">
                            قيمة البديل
                          </span>
                          <span className="font-bold text-primary num">
                            <Money value={replacementTotal} />
                          </span>
                        </div>
                      </div>

                      <div
                        className={cn(
                          "rounded-xl border p-3 flex items-center justify-between",
                          priceDifference > 0
                            ? "border-primary/30 bg-primary-soft/20 text-primary"
                            : priceDifference < 0
                              ? "border-warning/30 bg-warning/10 text-warning"
                              : "border-success/30 bg-success-soft/20 text-success",
                        )}
                      >
                        <span className="text-xs font-bold">
                          {priceDifference > 0
                            ? "المطلوب من العميل دفعه (فرق السعر):"
                            : priceDifference < 0
                              ? "الباقي المستحق رده للعميل:"
                              : "استبدال متكافئ (بدون فرق):"}
                        </span>
                        <span className="text-lg font-black num font-mono">
                          {formatNumber(Math.abs(priceDifference))} ج.م
                        </span>
                      </div>

                      <Button
                        size="lg"
                        className="w-full gap-2 font-bold"
                        disabled={
                          !canReturn ||
                          refundTotal <= 0 ||
                          replacementLines.length === 0 ||
                          submitExchange.isPending
                        }
                        loading={submitExchange.isPending}
                        onClick={() => submitExchange.mutate()}
                      >
                        <ArrowLeftRight className="size-4" />
                        <span>إتمام عملية الاستبدال</span>
                      </Button>
                    </div>
                  </div>
                </div>
              </TabsContent>
            </Tabs>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="تأكيد المرتجع؟"
        description={`سيتم إرجاع الأصناف المحددة للمخزون ورد مبلغ ${formatNumber(refundTotal)} ج.م (${refundDestination(data.sale.payment_method)}).`}
        confirmLabel="تأكيد المرتجع"
        tone="danger"
        loading={submitReturn.isPending}
        onConfirm={() => submitReturn.mutate()}
      />

      <Dialog open={!!slip} onOpenChange={(o) => !o && setSlip(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>تم تسجيل المرتجع</DialogTitle>
          </DialogHeader>
          <div className="scrollbar-thin max-h-[50dvh] overflow-y-auto rounded-lg border border-border">
            {slip && <ReturnReceipt data={slip} />}
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setSlip(null)}>
              إغلاق
            </Button>
            <Button autoFocus onClick={() => window.print()}>
              <Printer /> طباعة الإيصال
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {slip && (
        <PrintPortal>
          <ReturnReceipt data={slip} />
        </PrintPortal>
      )}
    </>
  );
}
