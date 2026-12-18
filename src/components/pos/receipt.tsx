import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { formatDateTime, formatMoney, formatNumber } from "@/lib/format";
import { lineTotal, PAYMENT_LABELS, type CartLine, type PaymentMethod } from "@/lib/pos";
import { APP_NAME } from "@/lib/seo";
import { getStoreProfileSettings, type StoreProfileSettings } from "@/lib/store-profile";

export interface ReceiptData {
  invoiceNo: number;
  createdAt: string;
  cashierName: string;
  customerName: string | null;
  method: PaymentMethod;
  lines: CartLine[];
  subtotal: number;
  discount: number;
  total: number;
  paid: number;
  change: number;
}

const qty = (n: number) => formatNumber(n, Number.isInteger(n) ? 0 : 2);

/** The 80 mm receipt body, used on screen and on paper. */
export function Receipt({
  data,
  profileOverride,
}: {
  data: ReceiptData;
  profileOverride?: StoreProfileSettings;
}) {
  const row = "flex justify-between gap-2";
  const profile = profileOverride ?? getStoreProfileSettings();
  const hasBanner = Boolean(profile.storeLogoDataUrl);
  const showHeaderText = !hasBanner || profile.hideTextWhenBanner === false;

  return (
    <div className="receipt-paper py-3 px-1 text-[12px] leading-relaxed" dir="rtl">
      {/* Header: Full-width horizontal banner OR text header */}
      <div className="text-center space-y-1 pb-2">
        {hasBanner && (
          <img
            src={profile.storeLogoDataUrl}
            alt={profile.storeName || APP_NAME}
            className="w-full aspect-[3/1] max-h-24 object-cover rounded border border-border-strong/30 mb-1.5"
          />
        )}
        {showHeaderText && (
          <>
            <p className="text-base font-black tracking-tight">{profile.storeName || "متجري"}</p>
            {profile.storeAddress && (
              <p className="text-[11px] opacity-85">{profile.storeAddress}</p>
            )}
            {profile.storePhone && (
              <p className="text-[11px] num opacity-85" dir="ltr">
                {profile.storePhone}
              </p>
            )}
          </>
        )}
      </div>

      {/* Invoice Banner */}
      <div className="my-1.5 rounded border border-dashed border-border-strong px-2 py-1.5 text-[11px] space-y-0.5">
        <div className={row}>
          <span className="font-bold">فاتورة بيع</span>
          <span className="num font-black">#{data.invoiceNo}</span>
        </div>
        <div className={row}>
          <span>التاريخ</span>
          <span className="num">{formatDateTime(data.createdAt)}</span>
        </div>
        <div className={row}>
          <span>الكاشير</span>
          <span className="font-semibold">{data.cashierName}</span>
        </div>
        {data.customerName && (
          <div className={row}>
            <span>العميل</span>
            <span className="font-semibold">{data.customerName}</span>
          </div>
        )}
      </div>

      {/* Items Table */}
      <div className="mt-2 border-t border-b border-dashed border-border-strong py-1.5">
        <div className="flex justify-between text-[10px] font-bold opacity-75 pb-1 border-b border-dotted border-border-strong">
          <span className="flex-1">الصنف</span>
          <span className="shrink-0 text-end">الإجمالي</span>
        </div>
        <ul className="divide-y divide-dotted divide-border-strong/60">
          {data.lines.map((l) => (
            <li key={l.productId} className="py-1.5 space-y-0.5">
              <div className="flex items-start justify-between gap-2">
                <span className="font-bold leading-snug">{l.name}</span>
                <span className="shrink-0 whitespace-nowrap text-end num font-bold">
                  {formatMoney(lineTotal(l), { symbol: false })}
                </span>
              </div>
              <div className="text-[11px] opacity-80 num">
                {qty(l.quantity)} {l.unit} × {formatMoney(l.price, { symbol: false })}
              </div>
            </li>
          ))}
        </ul>
      </div>

      {/* Totals */}
      <div className="mt-2 space-y-1 text-[11px]">
        <div className={row}>
          <span>المجموع الفرعي</span>
          <span className="num font-semibold">{formatMoney(data.subtotal)}</span>
        </div>
        {data.discount > 0 && (
          <div className={row}>
            <span>الخصم</span>
            <span className="num font-semibold">-{formatMoney(data.discount)}</span>
          </div>
        )}
        <div
          className={`${row} my-1.5 border-y-2 border-dashed border-border-strong py-1.5 text-sm font-black`}
        >
          <span>الإجمالي النهائي</span>
          <span className="num">{formatMoney(data.total)}</span>
        </div>
        <div className={row}>
          <span>طريقة الدفع</span>
          <span className="font-bold">{PAYMENT_LABELS[data.method]}</span>
        </div>
        {data.method === "cash" && (
          <>
            <div className={row}>
              <span>المدفوع</span>
              <span className="num">{formatMoney(data.paid)}</span>
            </div>
            <div className={row}>
              <span>الباقي</span>
              <span className="num font-bold">{formatMoney(data.change)}</span>
            </div>
          </>
        )}
        {data.method === "credit" && (
          <div className={row}>
            <span>المستحق على العميل</span>
            <span className="num font-bold">{formatMoney(data.total)}</span>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="mt-3 border-t border-dashed border-border-strong pt-2 text-center space-y-0.5">
        <p className="text-[11px] font-semibold">{profile.receiptFooter || "شكرًا لزيارتكم"}</p>
        <p className="text-[9px] opacity-60">{APP_NAME}</p>
      </div>
    </div>
  );
}

/** Off-screen copy that is the only thing printed (see .receipt-print-root in styles.css). */
export function PrintPortal({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  return createPortal(<div className="receipt-print-root">{children}</div>, document.body);
}

export function PrintableReceipt({ data }: { data: ReceiptData | null }) {
  if (!data) return null;
  return (
    <PrintPortal>
      <Receipt data={data} />
    </PrintPortal>
  );
}

export interface TreasuryReceiptData {
  receiptNo: string;
  title: string;
  createdAt: string;
  cashierName: string;
  amount: number;
  fee: number;
  customerTotal: number;
  balanceMovement: string;
  cashMovement: string;
}

/** Printable receipt for a wallet or machine service operation (not a merchandise sale). */
export function TreasuryReceipt({ data }: { data: TreasuryReceiptData }) {
  const row = "flex justify-between gap-2";
  const profile = getStoreProfileSettings();
  const hasBanner = Boolean(profile.storeLogoDataUrl);
  const showHeaderText = !hasBanner || profile.hideTextWhenBanner === false;

  return (
    <div className="receipt-paper py-3 px-1 text-[12px] leading-relaxed" dir="rtl">
      <div className="text-center space-y-1 pb-2">
        {hasBanner && (
          <img
            src={profile.storeLogoDataUrl}
            alt={profile.storeName || APP_NAME}
            className="w-full aspect-[3/1] max-h-24 object-cover rounded border border-border-strong/30 mb-1.5"
          />
        )}
        {showHeaderText && (
          <>
            <p className="text-base font-black">{profile.storeName || "متجري"}</p>
            {profile.storeAddress && <p className="text-[11px] opacity-85">{profile.storeAddress}</p>}
            {profile.storePhone && (
              <p className="text-[11px] num opacity-85" dir="ltr">{profile.storePhone}</p>
            )}
          </>
        )}
      </div>

      <div className="my-1.5 rounded border border-dashed border-border-strong px-2 py-1.5 text-[11px] space-y-1">
        <div className={row}>
          <span className="font-bold">إيصال خدمة</span>
          <span className="num font-black" dir="ltr">{data.receiptNo}</span>
        </div>
        <div className={row}>
          <span>نوع العملية</span>
          <span className="font-semibold">{data.title}</span>
        </div>
        <div className={row}>
          <span>التاريخ</span>
          <span className="num">{formatDateTime(data.createdAt)}</span>
        </div>
        <div className={row}>
          <span>الكاشير</span>
          <span className="font-semibold">{data.cashierName || "—"}</span>
        </div>
      </div>

      <div className="my-2 space-y-1 border-y border-dashed border-border-strong py-2 text-[11px]">
        <div className={row}>
          <span>قيمة الخدمة الأساسية</span>
          <span className="num">{formatMoney(data.amount)}</span>
        </div>
        <div className={row}>
          <span>العمولة / ربح الخدمة</span>
          <span className="num">{formatMoney(data.fee)}</span>
        </div>
        <div className={`${row} border-t border-dashed border-border-strong pt-1.5 text-sm font-black`}>
          <span>إجمالي التعامل</span>
          <span className="num">{formatMoney(data.customerTotal)}</span>
        </div>
      </div>

      <div className="space-y-1 text-[11px]">
        <p className="font-bold">تسوية الأرصدة</p>
        <div className={row}>
          <span>حركة رصيد الخدمة</span>
          <span className="font-semibold text-start">{data.balanceMovement}</span>
        </div>
        <div className={row}>
          <span>حركة درج الكاش</span>
          <span className="font-semibold text-start">{data.cashMovement}</span>
        </div>
      </div>

      <div className="mt-3 border-t border-dashed border-border-strong pt-2 text-center space-y-0.5">
        <p className="text-[11px] font-semibold">{profile.receiptFooter || "شكراً لتعاملكم معنا"}</p>
        <p className="text-[9px] opacity-60">{APP_NAME}</p>
      </div>
    </div>
  );
}

export function PrintableTreasuryReceipt({ data }: { data: TreasuryReceiptData | null }) {
  if (!data) return null;
  return (
    <PrintPortal>
      <TreasuryReceipt data={data} />
    </PrintPortal>
  );
}

export interface ReturnReceiptData {
  returnNo: number;
  invoiceNo: number;
  createdAt: string;
  cashierName: string;
  customerName: string | null;
  method: PaymentMethod;
  lines: { name: string; quantity: number; refund: number }[];
  total: number;
}

/** 80 mm return slip. */
export function ReturnReceipt({ data }: { data: ReturnReceiptData }) {
  const row = "flex justify-between gap-2";
  const profile = getStoreProfileSettings();
  const hasBanner = Boolean(profile.storeLogoDataUrl);
  const showHeaderText = !hasBanner || profile.hideTextWhenBanner === false;
  return (
    <div className="receipt-paper py-3 px-1 text-[12px] leading-relaxed" dir="rtl">
      <div className="text-center space-y-1 pb-2">
        {hasBanner && (
          <img
            src={profile.storeLogoDataUrl}
            alt={profile.storeName || APP_NAME}
            className="w-full aspect-[3/1] max-h-24 object-cover rounded border border-border-strong/30 mb-1.5"
          />
        )}
        {showHeaderText && (
          <>
            <p className="text-base font-black">{profile.storeName || "متجري"}</p>
            {profile.storePhone && (
              <p className="text-[11px] num opacity-85" dir="ltr">
                {profile.storePhone}
              </p>
            )}
          </>
        )}
      </div>

      <div className="my-1.5 rounded border border-dashed border-border-strong px-2 py-1.5 text-[11px] space-y-0.5">
        <div className={row}>
          <span className="font-bold">إيصال مرتجع</span>
          <span className="num font-black">#{data.returnNo}</span>
        </div>
        <div className={row}>
          <span>من فاتورة رقم</span>
          <span className="num font-bold">#{data.invoiceNo}</span>
        </div>
        <div className={row}>
          <span>التاريخ</span>
          <span className="num">{formatDateTime(data.createdAt)}</span>
        </div>
        <div className={row}>
          <span>الكاشير</span>
          <span>{data.cashierName}</span>
        </div>
        {data.customerName && (
          <div className={row}>
            <span>العميل</span>
            <span>{data.customerName}</span>
          </div>
        )}
      </div>

      <ul className="my-2 divide-y divide-dotted divide-border-strong border-y border-dashed border-border-strong py-1.5">
        {data.lines.map((l, i) => (
          <li key={i} className={`${row} py-1`}>
            <span className="font-semibold">
              {l.name} × <span className="num">{qty(l.quantity)}</span>
            </span>
            <span className="num font-bold">{formatMoney(l.refund, { symbol: false })}</span>
          </li>
        ))}
      </ul>

      <div
        className={`${row} my-1.5 border-b border-dashed border-border-strong pb-1.5 text-sm font-black`}
      >
        <span>إجمالي المرتجع</span>
        <span className="num">{formatMoney(data.total)}</span>
      </div>
      <div className={row}>
        <span>طريقة الرد</span>
        <span className="font-bold">{PAYMENT_LABELS[data.method]}</span>
      </div>
    </div>
  );
}
