/**
 * Number, money and date formatting for LIV Cashier.
 * Arabic UI text with Western digits (123) and the Egyptian pound shown after the amount.
 */

export const CURRENCY_SYMBOL = "ج.م";
const LOCALE = "ar-EG-u-nu-latn";

const moneyFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const integerFormatter = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** 1250.5 -> "1,250.50 ج.م" */
export function formatMoney(value: number, opts: { symbol?: boolean } = {}): string {
  const { symbol = true } = opts;
  const safe = Number.isFinite(value) ? value : 0;
  const abs = moneyFormatter.format(Math.abs(safe));
  const signed = safe < 0 ? `-${abs}` : abs;
  return symbol ? `${signed} ${CURRENCY_SYMBOL}` : signed;
}

/** 12500 -> { text: "12.5K", isCompacted: true }, 1500000 -> { text: "1.5M", isCompacted: true } */
export function formatCompactNumber(value: number): { text: string; isCompacted: boolean } {
  const safe = Number.isFinite(value) ? value : 0;
  const abs = Math.abs(safe);
  const sign = safe < 0 ? "-" : "";

  const trimDecimals = (num: number) => Number(num.toFixed(2)).toString();

  if (abs >= 1_000_000_000_000) {
    return { text: `${sign}${trimDecimals(abs / 1_000_000_000_000)}T`, isCompacted: true };
  }
  if (abs >= 1_000_000_000) {
    return { text: `${sign}${trimDecimals(abs / 1_000_000_000)}B`, isCompacted: true };
  }
  if (abs >= 1_000_000) {
    return { text: `${sign}${trimDecimals(abs / 1_000_000)}M`, isCompacted: true };
  }
  if (abs >= 1_000) {
    return { text: `${sign}${trimDecimals(abs / 1_000)}K`, isCompacted: true };
  }
  return { text: `${sign}${moneyFormatter.format(abs)}`, isCompacted: false };
}

/** 12500 -> "12,500" */
export function formatNumber(value: number, fractionDigits = 0): string {
  if (!Number.isFinite(value)) return "0";
  if (fractionDigits === 0) return integerFormatter.format(value);
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value);
}

/** 0.125 -> "12.5%" */
export function formatPercent(value: number, fractionDigits = 1): string {
  return `${formatNumber(value * 100, fractionDigits)}%`;
}

/** Arabic month names, Western digits: "20 نوفمبر 2026" */
export function formatDate(date: Date | string | number): string {
  const d = new Date(date);
  return new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "long", year: "numeric" }).format(
    d,
  );
}

/** "20 نوفمبر 2026، 6:24 م" */
export function formatDateTime(date: Date | string | number): string {
  const d = new Date(date);
  return new Intl.DateTimeFormat(LOCALE, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
}

/** Compact unit abbreviation for tight tables/cards when sidebar is open. */
export function shortUnit(unit: string | null | undefined): string {
  const u = (unit ?? "").trim();
  const map: Record<string, string> = {
    قطعة: "ق",
    قطعه: "ق",
    علبة: "ع",
    علبه: "ع",
    كيلو: "كج",
    كيلوجرام: "كج",
    كجم: "كج",
    جرام: "جم",
    كرتونة: "كرت",
    كرتونه: "كرت",
    زجاجة: "ز",
    زجاجه: "ز",
    خدمة: "خ",
    خدمه: "خ",
  };
  return map[u] ?? u;
}
