import type { LucideIcon } from "lucide-react";
import { TrendingDown, TrendingUp } from "lucide-react";
import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { MetricInfo, type MetricInfoProps } from "@/components/app/metric-info";
import { formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";

const toneStyles = {
  primary: "bg-primary-soft text-primary",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-destructive-soft text-destructive",
  info: "bg-info-soft text-info",
} as const;

interface StatCardProps {
  label: string;
  value: ReactNode;
  icon: LucideIcon;
  tone?: keyof typeof toneStyles | undefined;
  /** Change vs previous period, as a fraction (0.12 = +12%) */
  change?: number | undefined;
  hint?: string | undefined;
  loading?: boolean | undefined;
  info?: Omit<MetricInfoProps, "title">;
}

export function StatCard({
  label,
  value,
  icon: Icon,
  tone = "primary",
  change,
  hint,
  loading,
  info,
}: StatCardProps) {
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <p className="text-caption font-medium text-muted-foreground">{label}</p>
            {info && <MetricInfo title={label} {...info} />}
          </div>
          <div className="mt-2 text-title md:text-[1.625rem]">
            {loading ? <Skeleton className="h-8 w-28" /> : value}
          </div>
        </div>
        <div
          className={cn(
            "flex size-11 shrink-0 items-center justify-center rounded-xl",
            toneStyles[tone],
          )}
        >
          <Icon className="size-5" aria-hidden />
        </div>
      </div>
      {(change !== undefined || hint) && !loading && (
        <div className="mt-3 flex items-center gap-2 text-caption">
          {change !== undefined && (
            <span
              dir="ltr"
              className={cn(
                "num inline-flex items-center gap-1 font-semibold",
                change >= 0 ? "text-success" : "text-destructive",
              )}
            >
              {change >= 0 ? (
                <TrendingUp className="size-3.5" />
              ) : (
                <TrendingDown className="size-3.5" />
              )}
              {change >= 0 ? "+" : ""}
              {formatPercent(change)}
            </span>
          )}
          {hint && <span className="text-muted-foreground">{hint}</span>}
        </div>
      )}
    </Card>
  );
}
