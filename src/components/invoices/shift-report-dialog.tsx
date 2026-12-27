import { ClipboardCheck, Printer } from "lucide-react";

import { Money } from "@/components/app/money";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatDateTime, formatNumber } from "@/lib/format";
import type { ShiftReport } from "@/lib/shift-reports";
import { cn } from "@/lib/utils";

function SummaryRow({
  label,
  value,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  tone?: "default" | "success" | "danger" | "warning";
}) {
  return (
    <div className="flex items-center justify-between gap-2 py-1 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span
        className={cn(
          "font-bold num whitespace-nowrap",
          tone === "success" && "text-emerald-600 dark:text-emerald-400",
          tone === "danger" && "text-destructive",
          tone === "warning" && "text-amber-600 dark:text-amber-400",
        )}
      >
        {value}
      </span>
    </div>
  );
}

export function ShiftReportDialog({
  report,
  onClose,
}: {
  report: ShiftReport | null;
  onClose: () => void;
}) {
  if (!report) return null;

  const isExact = Math.abs(report.difference) < 0.01;
  const isShort = report.difference < -0.01;

  return (
    <Dialog open={Boolean(report)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto p-5">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <ClipboardCheck className="size-4" />
            </span>
            <span>تقرير تقفيل الوردية #{report.reportNo}</span>
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3.5 text-sm">
          {/* 1. Shift info */}
          <div className="rounded-xl border border-border bg-muted/25 p-3">
            <p className="mb-1.5 text-[11px] font-bold text-foreground">بيانات الوردية</p>
            <SummaryRow label="المسؤول عن الوردية" value={report.cashierName || "—"} />
            <SummaryRow label="وقت الفتح" value={formatDateTime(report.openedAt)} />
            <SummaryRow label="وقت الإغلاق" value={formatDateTime(report.closedAt)} />
            <SummaryRow label="العهدة الافتتاحية (الدرج)" value={<Money value={report.openingCash} />} />
            <SummaryRow label="رصيد المحفظة الافتتاحي" value={<Money value={report.openingWallet} />} />
            <SummaryRow label="رصيد المكنة الافتتاحي" value={<Money value={report.openingMachine} />} />
          </div>

          {/* 2. Sales & Returns */}
          <div className="rounded-xl border border-border bg-card p-3">
            <p className="mb-1.5 text-[11px] font-bold text-foreground">المبيعات والمرتجعات</p>
            <SummaryRow
              label={`إجمالي المبيعات (${formatNumber(report.salesCount)} فاتورة)`}
              value={<Money value={report.salesTotal} />}
              tone="success"
            />
            <SummaryRow label="مبيعات نقدي" value={<Money value={report.cashSales} />} />
            {report.walletSales > 0 && (
              <SummaryRow label="مبيعات محفظة" value={<Money value={report.walletSales} />} />
            )}
            {report.cardSales > 0 && (
              <SummaryRow label="مبيعات بطاقة" value={<Money value={report.cardSales} />} />
            )}
            {report.creditSales > 0 && (
              <SummaryRow label="مبيعات آجل" value={<Money value={report.creditSales} />} />
            )}
            <SummaryRow
              label={`مرتجعات عادية (${formatNumber(report.normalReturnsCount)})`}
              value={<Money value={report.normalReturnsTotal} />}
              tone={report.normalReturnsTotal > 0 ? "warning" : "default"}
            />
            <SummaryRow
              label={`مرتجعات تالفة / عيب تصنيع (${formatNumber(report.damagedReturnsCount)})`}
              value={<Money value={report.damagedReturnsTotal} />}
              tone={report.damagedReturnsTotal > 0 ? "danger" : "default"}
            />
            {report.damagedGoodsLoss > 0 && (
              <SummaryRow
                label="خسائر التوالف خلال الوردية"
                value={<Money value={report.damagedGoodsLoss} />}
                tone="danger"
              />
            )}
          </div>

          {/* 3. Expenses & Treasury */}
          <div className="rounded-xl border border-border bg-card p-3">
            <p className="mb-1.5 text-[11px] font-bold text-foreground">المصروفات والمحفظة والمكنة</p>
            <SummaryRow
              label="المصروفات النقدية"
              value={<Money value={report.expensesTotal} />}
              tone={report.expensesTotal > 0 ? "danger" : "default"}
            />
            {report.supplierPaymentsTotal > 0 && (
              <SummaryRow
                label="سداد نقدي لموردين"
                value={<Money value={report.supplierPaymentsTotal} />}
                tone="danger"
              />
            )}
            {report.customerCollectionsTotal > 0 && (
              <SummaryRow
                label="تحصيل نقدي من عملاء"
                value={<Money value={report.customerCollectionsTotal} />}
                tone="success"
              />
            )}
            {report.depositsTotal > 0 && (
              <SummaryRow
                label="إيداعات / تغذية نقدية"
                value={<Money value={report.depositsTotal} />}
                tone="success"
              />
            )}
            <SummaryRow
              label="صافي عمولات المحفظة والمكنة"
              value={<Money value={report.opsFeeProfit} />}
              tone={report.opsFeeProfit > 0 ? "success" : "default"}
            />
            <SummaryRow label="المحفظة عند الإغلاق" value={<Money value={report.closingWallet} />} />
            <SummaryRow label="المكنة عند الإغلاق" value={<Money value={report.closingMachine} />} />
          </div>

          {/* 4. Cash reconciliation */}
          <div
            className={cn(
              "rounded-xl border p-3",
              isExact
                ? "border-emerald-500/30 bg-emerald-500/10"
                : isShort
                  ? "border-destructive/30 bg-destructive/10"
                  : "border-amber-500/30 bg-amber-500/10",
            )}
          >
            <p className="mb-1.5 text-[11px] font-bold text-foreground">جرد الدرج</p>
            <SummaryRow label="المتوقع في الدرج" value={<Money value={report.expectedCash} />} />
            <SummaryRow label="الفعلي (اللي اتعد)" value={<Money value={report.countedCash} />} />
            <SummaryRow
              label={isExact ? "الفرق (مطابق)" : isShort ? "الفرق (عجز)" : "الفرق (زيادة)"}
              value={<Money value={report.difference} />}
              tone={isExact ? "success" : isShort ? "danger" : "warning"}
            />
          </div>

          {report.notes && (
            <div className="rounded-xl border border-border bg-muted/20 p-2.5 text-xs text-muted-foreground">
              <span className="font-bold text-foreground">ملاحظات الإغلاق: </span>
              {report.notes}
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 pt-2">
          <Button type="button" variant="outline" onClick={() => window.print()}>
            <Printer className="size-4" />
            طباعة التقرير
          </Button>
          <Button type="button" onClick={onClose}>
            إغلاق
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
