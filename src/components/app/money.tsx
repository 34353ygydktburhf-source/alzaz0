import { CURRENCY_SYMBOL, formatCompactNumber, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

interface MoneyProps {
  value: number;
  className?: string | undefined;
  /** Show the currency symbol in a lighter, smaller style */
  symbolClassName?: string | undefined;
  tone?: "default" | "positive" | "negative" | "auto" | undefined;
  /** Compact >= 1,000 numbers as K / M / B / T with full amount on hover (default true). */
  compact?: boolean | undefined;
}

/** Financial value: tabular digits; compacts >= 1,000 as K / M / B / T so cards never overflow. */
export function Money({
  value,
  className,
  symbolClassName,
  tone = "default",
  compact = true,
}: MoneyProps) {
  const resolved = tone === "auto" ? (value < 0 ? "negative" : "default") : tone;
  const fullNumber = formatMoney(value, { symbol: false });
  const compacted = compact ? formatCompactNumber(value) : { text: fullNumber, isCompacted: false };
  const displayValue = compacted.text;

  return (
    <span
      title={compacted.isCompacted ? `${fullNumber} ${CURRENCY_SYMBOL}` : undefined}
      className={cn(
        "num inline-flex items-baseline gap-1 whitespace-nowrap font-bold max-w-full min-w-0",
        compacted.isCompacted && "cursor-help",
        resolved === "positive" && "text-success",
        resolved === "negative" && "text-destructive",
        className,
      )}
    >
      <span dir="ltr" className="truncate">
        {displayValue}
      </span>
      <span
        className={cn(
          "text-[0.75em] font-semibold text-muted-foreground shrink-0",
          symbolClassName,
        )}
      >
        {CURRENCY_SYMBOL}
      </span>
    </span>
  );
}
