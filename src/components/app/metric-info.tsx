import { Info } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export interface MetricInfoProps {
  title: string;
  summary: string;
  formula: string;
  details?: string[];
  example?: string;
  note?: string;
}

export function MetricInfo({
  title,
  summary,
  formula,
  details = [],
  example,
  note,
}: MetricInfoProps) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label={`شرح ${title}`}
          title={`كيف يحسب النظام: ${title}`}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-info/10 hover:text-info focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Info className="size-4" aria-hidden />
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md" dir="rtl">
        <DialogHeader className="text-right">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Info className="size-4 text-info" aria-hidden />
            {title}
          </DialogTitle>
          <DialogDescription className="text-right leading-6">{summary}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-sm">
          <section className="rounded-xl border border-border bg-surface-subtle/60 p-3">
            <p className="mb-1 text-xs font-bold text-muted-foreground">طريقة الحساب</p>
            <p className="font-semibold leading-7 text-foreground">{formula}</p>
          </section>

          {details.length > 0 && (
            <section className="space-y-1.5">
              <p className="text-xs font-bold text-muted-foreground">ما الذي يدخل في الحساب؟</p>
              <ul className="list-disc space-y-1 pe-5 text-xs leading-6 text-foreground">
                {details.map((detail) => (
                  <li key={detail}>{detail}</li>
                ))}
              </ul>
            </section>
          )}

          {example && (
            <section className="rounded-xl border border-border p-3">
              <p className="mb-1 text-xs font-bold text-muted-foreground">مثال مبسط</p>
              <p className="text-xs leading-6 text-foreground">{example}</p>
            </section>
          )}

          {note && (
            <p className="rounded-xl border border-warning/30 bg-warning/5 p-3 text-xs leading-6 text-foreground">
              <strong>ملاحظة:</strong> {note}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
