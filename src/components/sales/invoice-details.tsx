import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Copy,
  MessageCircle,
  Printer,
  ReceiptText,
  RotateCcw,
  Share2,
  User,
  Calendar,
  UserCheck,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Money } from "@/components/app/money";
import { PrintableReceipt, type ReceiptData } from "@/components/pos/receipt";
import { InvoiceStatusBadge, PaymentBadge } from "@/components/sales/invoice-badges";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { errorMessage } from "@/lib/catalog";
import { formatDateTime, formatNumber } from "@/lib/format";
import {
  formatInvoiceShareText,
  shareInvoiceExternal,
  shareInvoiceViaWhatsApp,
} from "@/lib/invoice-share";
import { getStoreProfileSettings } from "@/lib/store-profile";
import { PAYMENT_LABELS } from "@/lib/pos";
import { invoiceStatus, remainingQuantity } from "@/lib/sales";
import { invoiceDetailsQuery, type InvoiceDetails } from "@/lib/sales-data";

const qty = (n: number) => formatNumber(n, Number.isInteger(n) ? 0 : 2);

export function toReceiptData(d: InvoiceDetails): ReceiptData {
  return {
    invoiceNo: d.sale.invoice_no,
    createdAt: d.sale.created_at,
    cashierName: d.sale.cashier_name,
    customerName: d.sale.customer_name,
    method: d.sale.payment_method,
    lines: d.items.map((i) => ({
      productId: i.product_id ?? i.id,
      name: i.product_name,
      unit: i.unit,
      price: i.unit_price,
      quantity: i.quantity,
      stock: 0,
    })),
    subtotal: d.sale.subtotal,
    discount: d.sale.discount,
    total: d.sale.total,
    paid: d.sale.paid_amount,
    change: d.sale.change_amount,
  };
}

/** Invoice items, returns and actions (reprint, return). Opened by invoice number. */
export function InvoiceDetailsDialog({
  invoiceNo,
  onClose,
}: {
  invoiceNo: number;
  onClose: () => void;
}) {
  const { data, error, isPending } = useQuery(invoiceDetailsQuery(invoiceNo));
  const [printing, setPrinting] = useState(false);
  const fullyReturned = data
    ? data.items.every((i) => remainingQuantity(i.quantity, i.returned_quantity) === 0)
    : false;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-3xl flex max-h-[90dvh] flex-col overflow-hidden">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <DialogTitle>
              فاتورة رقم <span className="num">#{invoiceNo}</span>
            </DialogTitle>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => {
                void navigator.clipboard.writeText(String(invoiceNo));
                toast.success(`تم نسخ رقم الفاتورة: ${invoiceNo}`);
              }}
              title="نسخ رقم الفاتورة"
              className="size-7 text-muted-foreground hover:text-primary"
            >
              <Copy className="size-3.5" />
            </Button>
          </div>
          {data && (
            <DialogDescription>
              {formatDateTime(data.sale.created_at)} · الكاشير: {data.sale.cashier_name || "—"}
              {data.sale.customer_name ? ` · العميل: ${data.sale.customer_name}` : ""}
            </DialogDescription>
          )}
        </DialogHeader>

        {isPending && (
          <div className="grid gap-2">
            <Skeleton className="h-8" />
            <Skeleton className="h-24" />
          </div>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {errorMessage(error)}
          </p>
        )}

        {data && (
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain pe-1 scrollbar-thin">
            {/* Top Summary Metadata Grid */}
            <div className="shrink-0 rounded-xl border border-border bg-surface-subtle/40 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <PaymentBadge method={data.sale.payment_method} />
                  <InvoiceStatusBadge
                    status={invoiceStatus(data.sale.total, data.refunded, data.sale.payment_method)}
                  />
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground num">
                  <Calendar className="size-3.5" />
                  {formatDateTime(data.sale.created_at)}
                </span>
              </div>

              <div className="grid gap-2 sm:grid-cols-2 text-xs pt-2 border-t border-border/50">
                <div className="flex items-center gap-2">
                  <UserCheck className="size-3.5 text-primary shrink-0" />
                  <span className="text-muted-foreground">الكاشير:</span>
                  <span className="font-bold text-foreground">{data.sale.cashier_name || "—"}</span>
                </div>
                <div className="flex items-center gap-2">
                  <User className="size-3.5 text-primary shrink-0" />
                  <span className="text-muted-foreground">العميل:</span>
                  <span className="font-bold text-foreground">
                    {data.sale.customer_name || "عميل نقدي"}
                  </span>
                </div>
              </div>
            </div>

            <div className="shrink-0 rounded-xl border border-border overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-surface-subtle/50">
                    <TableHead>الصنف</TableHead>
                    <TableHead>السعر</TableHead>
                    <TableHead>الكمية</TableHead>
                    <TableHead>المرتجع</TableHead>
                    <TableHead>الإجمالي</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((i) => (
                    <TableRow key={i.id}>
                      <TableCell className="font-semibold">{i.product_name}</TableCell>
                      <TableCell>
                        <Money value={i.unit_price} className="font-medium" />
                      </TableCell>
                      <TableCell className="num">
                        {qty(i.quantity)} {i.unit}
                      </TableCell>
                      <TableCell className="num">
                        {i.returned_quantity > 0 ? qty(i.returned_quantity) : "—"}
                      </TableCell>
                      <TableCell>
                        <Money value={i.line_total} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <dl className="shrink-0 ms-auto grid w-full max-w-xs gap-1.5 rounded-xl border border-border bg-surface-subtle/30 p-3.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">المجموع</dt>
                <dd>
                  <Money value={data.sale.subtotal} className="font-medium" />
                </dd>
              </div>
              {data.sale.discount > 0 && (
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">الخصم</dt>
                  <dd>
                    <Money value={-data.sale.discount} tone="negative" />
                  </dd>
                </div>
              )}
              <div className="flex justify-between border-t border-border pt-1.5 font-bold">
                <dt>الإجمالي</dt>
                <dd>
                  <Money value={data.sale.total} className="text-primary" />
                </dd>
              </div>
              {data.refunded > 0 && (
                <>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">المرتجعات</dt>
                    <dd>
                      <Money value={-data.refunded} tone="negative" />
                    </dd>
                  </div>
                  <div className="flex justify-between border-t border-border pt-1 font-bold">
                    <dt>الصافي النهائي</dt>
                    <dd>
                      <Money value={data.sale.total - data.refunded} />
                    </dd>
                  </div>
                </>
              )}
            </dl>

            {data.returns.length > 0 && (
              <div className="shrink-0 grid gap-2">
                <h3 className="font-bold">المرتجعات على هذه الفاتورة</h3>
                <ul className="grid gap-2">
                  {data.returns.map((r) => (
                    <li key={r.id} className="rounded-xl border border-border p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold">
                          مرتجع <span className="num">#{r.return_no}</span> ·{" "}
                          {formatDateTime(r.created_at)}
                        </span>
                        <Money value={r.total} />
                      </div>
                      <p className="mt-1 text-muted-foreground">
                        {r.items.map((i) => `${i.product_name} × ${qty(i.quantity)}`).join("، ")} ·{" "}
                        {PAYMENT_LABELS[r.refund_method]} · {r.cashier_name}
                        {r.reason ? ` · ${r.reason}` : ""}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        <DialogFooter className="gap-2">
          {data && !fullyReturned && (
            <Button variant="secondary" asChild>
              <Link to="/returns" search={{ invoice: invoiceNo }} onClick={onClose}>
                <RotateCcw /> عمل مرتجع
              </Link>
            </Button>
          )}
          {data && (
            <>
              <Button
                type="button"
                variant="outline"
                className="gap-1.5 text-emerald-700 dark:text-emerald-300"
                onClick={() => {
                  const rd = toReceiptData(data);
                  const txt = formatInvoiceShareText({
                    storeName: getStoreProfileSettings().storeName || "LIV Cashier",
                    invoiceNo: rd.invoiceNo,
                    createdAt: rd.createdAt,
                    cashierName: rd.cashierName,
                    customerName: rd.customerName,
                    methodLabel: PAYMENT_LABELS[rd.method],
                    lines: rd.lines,
                    subtotal: rd.subtotal,
                    discount: rd.discount,
                    total: rd.total,
                    paid: rd.paid,
                    change: rd.change,
                  });
                  shareInvoiceViaWhatsApp(txt);
                }}
              >
                <MessageCircle className="size-4" />
                <span>إرسال واتساب</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                className="gap-1.5"
                onClick={async () => {
                  const rd = toReceiptData(data);
                  const txt = formatInvoiceShareText({
                    storeName: getStoreProfileSettings().storeName || "LIV Cashier",
                    invoiceNo: rd.invoiceNo,
                    createdAt: rd.createdAt,
                    cashierName: rd.cashierName,
                    customerName: rd.customerName,
                    methodLabel: PAYMENT_LABELS[rd.method],
                    lines: rd.lines,
                    subtotal: rd.subtotal,
                    discount: rd.discount,
                    total: rd.total,
                    paid: rd.paid,
                    change: rd.change,
                  });
                  const res = await shareInvoiceExternal(`فاتورة #${rd.invoiceNo}`, txt);
                  toast.success(
                    res === "shared" ? "تمت مشاركة الفاتورة" : "تم نسخ نص الفاتورة للمشاركة",
                  );
                }}
              >
                <Share2 className="size-4" />
                <span>مشاركة</span>
              </Button>
              <Button
                onClick={() => {
                  setPrinting(true);
                  setTimeout(() => window.print(), 50);
                }}
              >
                <Printer /> إعادة طباعة
              </Button>
            </>
          )}
        </DialogFooter>
        {data && printing && <PrintableReceipt data={toReceiptData(data)} />}
      </DialogContent>
    </Dialog>
  );
}
