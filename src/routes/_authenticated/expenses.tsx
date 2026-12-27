import { saveExportedFile } from "@/lib/desktop-bridge";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
  ArrowDownLeft,
  ArrowUpRight,
  FileSpreadsheet,
  Plus,
  Receipt,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/app/empty-state";
import { Field } from "@/components/app/field";
import { Money } from "@/components/app/money";
import { PageHeader } from "@/components/app/page-header";
import { SearchField } from "@/components/app/search-field";
import { StatCard } from "@/components/app/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { useCurrentStaff } from "@/hooks/use-current-staff";
import { formatDateTime, formatNumber } from "@/lib/format";
import {
  addMockExpenseDurable,
  deleteMockExpenseDurable,
  getMockExpenses,
  type ExpenseCategory,
  type ExpenseRecord,
} from "@/lib/mock-data";
import { voidTreasuryEventAndExpenseDurable } from "@/lib/treasury";
import { PAYMENT_LABELS, round2 } from "@/lib/pos";
import { pageMeta } from "@/lib/seo";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/expenses")({
  head: () => ({
    meta: pageMeta("المصروفات والصندوق", "تسجيل المصروفات ومتابعة حركة النقدية في الصندوق."),
  }),
  component: ExpensesPage,
});

const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  rent: "إيجار",
  utilities: "كهرباء ومياه وإنترنت",
  salaries: "رواتب ومكافآت",
  maintenance: "صيانة وإصلاحات",
  supplies: "مستلزمات تشغيل",
  other: "مصروفات نثرية أخرى",
};

function ExpensesPage() {
  const qc = useQueryClient();
  const { data: staff } = useCurrentStaff();
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | "expense" | "deposit">("all");
  const [catFilter, setCatFilter] = useState<"all" | ExpenseCategory>("all");
  const [dialogKind, setDialogKind] = useState<"expense" | "deposit" | null>(null);

  const { data: records = [] } = useQuery({
    queryKey: ["expenses"],
    queryFn: () => getMockExpenses(),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      const matchesQ = !q || r.title.toLowerCase().includes(q) || r.note.toLowerCase().includes(q);
      const matchesKind = kindFilter === "all" || r.kind === kindFilter;
      const matchesCat = catFilter === "all" || r.category === catFilter;
      return matchesQ && matchesKind && matchesCat;
    });
  }, [records, search, kindFilter, catFilter]);

  const totalExpenses = round2(
    records.filter((r) => r.kind === "expense").reduce((a, r) => a + r.amount, 0),
  );
  const totalDeposits = round2(
    records.filter((r) => r.kind === "deposit").reduce((a, r) => a + r.amount, 0),
  );
  const netImpact = round2(totalDeposits - totalExpenses);

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const expense = getMockExpenses().find((entry) => entry.id === id);
      if (!expense) throw new Error("السجل غير موجود أو سبق حذفه.");

      if (expense.treasury_event_id) {
        const voided = await voidTreasuryEventAndExpenseDurable(
          expense.treasury_event_id,
          expense.id,
          "إلغاء من شاشة المصروفات والصندوق",
          staff?.fullName ?? "إدارة النظام",
        );
        if (!voided) {
          throw new Error("تعذر العثور على حركة الخزينة المرتبطة أو سبق إلغاؤها.");
        }
        return;
      }

      const deleted = await deleteMockExpenseDurable(id);
      if (!deleted) throw new Error("تعذر حذف سجل المصروفات.");
    },
    onSuccess: () => {
      toast.success("تم تحديث سجل المصروفات وتسوية حركة الخزينة المرتبطة.");
      void qc.invalidateQueries({ queryKey: ["expenses"] });
      void qc.invalidateQueries({ queryKey: ["pos-shift"] });
      void qc.invalidateQueries({ queryKey: ["financial-report"] });
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : "تعذر تحديث سجل المصروفات.");
    },
  });

  const handleExport = () => {
    const rows = [
      ["التاريخ", "النوع", "البند", "التصنيف", "الوسيلة", "المبلغ", "بواسطة", "ملاحظات"],
      ...filtered.map((r) => [
        formatDateTime(r.created_at),
        r.kind === "expense" ? "مصروف / سحب" : "إيداع بالصندوق",
        r.title,
        CATEGORY_LABELS[r.category],
        PAYMENT_LABELS[r.method] ?? r.method,
        String(r.amount),
        r.created_by,
        r.note,
      ]),
    ];
    const csv =
      "\uFEFF" + rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n");
    const fileName = "المصروفات-والصندوق.csv";
    void saveExportedFile(fileName, csv, "text/csv;charset=utf-8;", false);
    toast.success("تم تصدير سجل المصروفات والصندوق بنجاح");
  };

  return (
    <div className="page-container space-y-5">
      <PageHeader
        title="المصروفات والصندوق"
        description="تسجيل المصروفات النثرية وحركات السحب والإيداع مع ربط مباشر بدرج الكاشير."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={handleExport}
              disabled={!filtered.length}
              className="gap-1.5 font-bold"
            >
              <FileSpreadsheet className="size-4 text-success" />
              <span className="hidden sm:inline">تصدير Excel</span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setDialogKind("deposit")}
              className="gap-1.5 font-bold text-success border border-success/20"
            >
              <ArrowDownLeft className="size-4" />
              <span>إيداع بالصندوق</span>
            </Button>
            <Button
              size="sm"
              onClick={() => setDialogKind("expense")}
              className="gap-1.5 font-bold"
            >
              <Plus className="size-4" />
              <span>تسجيل مصروف</span>
            </Button>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="إجمالي المصروفات"
          value={<Money value={totalExpenses} />}
          icon={TrendingDown}
          tone="danger"
        />
        <StatCard
          label="إجمالي الإيداعات"
          value={<Money value={totalDeposits} />}
          icon={TrendingUp}
          tone="success"
        />
        <StatCard
          label="صافي حركة الصندوق"
          value={<Money value={netImpact} tone={netImpact >= 0 ? "positive" : "negative"} />}
          icon={Wallet}
          tone="info"
        />
        <StatCard
          label="عدد الحركات"
          value={<span className="num">{formatNumber(records.length)}</span>}
          icon={Receipt}
        />
      </div>

      <Card className="p-4 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-col gap-3 sm:flex-row">
            <SearchField
              value={search}
              onValueChange={setSearch}
              placeholder="ابحث بعنوان المصروف أو الملاحظات…"
            />
            <Select value={catFilter} onValueChange={(v) => setCatFilter(v as typeof catFilter)}>
              <SelectTrigger className="sm:w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">كل البنود</SelectItem>
                {(Object.keys(CATEGORY_LABELS) as ExpenseCategory[]).map((k) => (
                  <SelectItem key={k} value={k}>
                    {CATEGORY_LABELS[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center gap-1.5">
            {(
              [
                { id: "all", label: "الكل" },
                { id: "expense", label: "مصروفات (−)" },
                { id: "deposit", label: "إيداعات (+)" },
              ] as const
            ).map((k) => (
              <button
                key={k.id}
                type="button"
                onClick={() => setKindFilter(k.id)}
                className={cn(
                  "rounded-full px-3 py-1 text-[11px] font-bold border transition-all",
                  kindFilter === k.id
                    ? "bg-primary text-primary-foreground border-primary shadow-2xs"
                    : "bg-surface-subtle text-muted-foreground border-border hover:text-foreground",
                )}
              >
                {k.label}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={Wallet}
            title={records.length ? "لا توجد نتائج مطابقة" : "لا توجد مصروفات أو حركات مسجلة"}
            description="سجّل مصروفاتك اليومية (إيجار، كهرباء، نثريات) لتخصم تلقائياً من الدرج وصافي الربح."
            action={
              <Button onClick={() => setDialogKind("expense")}>
                <Plus className="size-4" /> تسجيل أول مصروف
              </Button>
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>التاريخ</TableHead>
                <TableHead>النوع</TableHead>
                <TableHead>البند / البيان</TableHead>
                <TableHead>التصنيف</TableHead>
                <TableHead>الوسيلة</TableHead>
                <TableHead>المبلغ</TableHead>
                <TableHead>بواسطة</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="num text-xs text-muted-foreground whitespace-nowrap">
                    {formatDateTime(r.created_at)}
                  </TableCell>
                  <TableCell>
                    {r.kind === "expense" ? (
                      <Badge variant="danger" className="gap-1">
                        <ArrowUpRight className="size-3" /> مصروف
                      </Badge>
                    ) : (
                      <Badge variant="success" className="gap-1">
                        <ArrowDownLeft className="size-3" /> إيداع
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="font-bold text-foreground">
                    {r.title}
                    {r.note && (
                      <span className="block text-[11px] font-normal text-muted-foreground">
                        {r.note}
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className="text-[11px]">
                      {CATEGORY_LABELS[r.category]}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs">{PAYMENT_LABELS[r.method] ?? r.method}</TableCell>
                  <TableCell
                    className={cn(
                      "num font-black",
                      r.kind === "expense" ? "text-destructive" : "text-success",
                    )}
                  >
                    {r.kind === "expense" ? "−" : "+"} <Money value={r.amount} />
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{r.created_by}</TableCell>
                  <TableCell>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      className="text-destructive hover:bg-destructive/10"
                      onClick={() => remove.mutate(r.id)}
                      title="حذف"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      {dialogKind && (
        <ExpenseDialog
          kind={dialogKind}
          staffName={staff?.fullName ?? "المالك"}
          onClose={() => setDialogKind(null)}
        />
      )}
    </div>
  );
}

function ExpenseDialog({
  kind,
  staffName,
  onClose,
}: {
  kind: "expense" | "deposit";
  staffName: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<ExpenseCategory>(
    kind === "deposit" ? "other" : "supplies",
  );
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"cash" | "card" | "wallet">("cash");
  const [note, setNote] = useState("");

  const save = useMutation({
    mutationFn: async () => {
      const val = Number(amount);
      if (!title.trim()) throw new Error("أدخل بيان المصروف أو الإيداع");
      if (!Number.isFinite(val) || val <= 0) throw new Error("أدخل مبلغاً صحيحاً أكبر من صفر");
      await addMockExpenseDurable({
        title: title.trim(),
        category,
        amount: val,
        kind,
        method,
        note: note.trim(),
        created_by: staffName,
      });
    },
    onSuccess: () => {
      toast.success(
        kind === "expense" ? "تم تسجيل المصروف وخصمه من الصندوق" : "تم تسجيل الإيداع في الصندوق",
      );
      void qc.invalidateQueries({ queryKey: ["expenses"] });
      void qc.invalidateQueries({ queryKey: ["pos-shift"] });
      void qc.invalidateQueries({ queryKey: ["financial-report"] });
      onClose();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "حدث خطأ"),
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {kind === "expense" ? "تسجيل مصروف / سحب نقدي" : "إيداع نقدية بالصندوق"}
          </DialogTitle>
          <DialogDescription>
            {kind === "expense"
              ? "يُخصم المبلغ تلقائياً من درج الكاشير إذا كانت الوسيلة نقدي."
              : "يُضاف المبلغ تلقائياً إلى رصيد درج الكاشير إذا كانت الوسيلة نقدي."}
          </DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={handleSubmit}>
          <Field label="البيان / الوصف" required>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                kind === "expense"
                  ? "مثال: فاتورة كهرباء، مستلزمات تغليف…"
                  : "مثال: دعم رصيد الدرج / فكة…"
              }
              autoFocus
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="المبلغ" required>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
              />
            </Field>
            <Field label="الوسيلة">
              <Select value={method} onValueChange={(v) => setMethod(v as typeof method)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">نقدي (درج الكاشير)</SelectItem>
                  <SelectItem value="card">حساب بنكي / فيزا</SelectItem>
                  <SelectItem value="wallet">محفظة إلكترونية</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </div>

          {kind === "expense" && (
            <Field label="التصنيف">
              <Select value={category} onValueChange={(v) => setCategory(v as ExpenseCategory)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(CATEGORY_LABELS) as ExpenseCategory[]).map((k) => (
                    <SelectItem key={k} value={k}>
                      {CATEGORY_LABELS[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}

          <Field label="ملاحظات (اختياري)">
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="تفاصيل إضافية…"
            />
          </Field>

          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              إلغاء
            </Button>
            <Button type="submit" loading={save.isPending}>
              حفظ
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
