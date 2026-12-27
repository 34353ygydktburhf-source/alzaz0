import { Info } from "lucide-react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

interface MetricInfoProps {
  /** Short title of the metric, e.g. "صافي المبيعات" */
  title: string;
  /** Simple Arabic explanation for non-accountants */
  description: string;
  /** Optional formula line shown in a subtle box */
  formula?: string;
  /** Optional live breakdown lines showing where the number came from */
  details?: string[];
  className?: string;
}

/** Small clickable "i" button that explains how a dashboard or report number is calculated. */
export function MetricInfo({
  title,
  description,
  formula,
  details,
  className,
}: MetricInfoProps) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          onClick={(e) => e.stopPropagation()}
          aria-label={`كيف يُحسب: ${title}`}
          title={`كيف يُحسب: ${title}`}
          className={cn(
            "inline-flex size-4.5 shrink-0 items-center justify-center rounded-full border border-border/70 bg-muted/60 text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer",
            className,
          )}
        >
          <Info className="size-3" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="bottom"
        dir="rtl"
        className="w-72 sm:w-80 space-y-2.5 p-3.5 text-right shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-1.5 text-xs font-extrabold text-foreground">
          <Info className="size-3.5 shrink-0 text-primary" aria-hidden />
          <span>{title}</span>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>
        {formula && (
          <div className="rounded-lg border border-primary/20 bg-primary/5 px-2.5 py-2 text-[11px] font-bold text-primary leading-relaxed">
            المعادلة: {formula}
          </div>
        )}
        {details && details.length > 0 && (
          <ul className="space-y-1 border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
            {details.map((line, idx) => (
              <li key={idx} className="leading-snug">
                • {line}
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
