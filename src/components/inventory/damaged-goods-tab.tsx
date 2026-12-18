import { Money } from "@/components/app/money";
import { AlertTriangle, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";

import { Field } from "@/components/app/field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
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
import type { Product } from "@/lib/catalog";
import {
  addDamagedGood,
  computeDamagedTotals,
  DAMAGED_GOODS_EVENT,
  deleteDamagedGood,
  getDamagedGoods,
  type DamagedItemRecord,
} from "@/lib/damaged-goods";
import { formatDateTime, formatMoney, formatNumber } from "@/lib/format";
import { addMockMovement, adjustMockStock } from "@/lib/mock-data";

export function DamagedGoodsTab({ products }: { products: Product[] }) {
  const qc = useQueryClient();
  const [records, setRecords] = useState<DamagedItemRecord[]>(() => getDamagedGoods());
  const [openAdd, setOpenAdd] = useState(false);
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [qtyStr, setQtyStr] = useState("1");
  const [reason, setReason] = useState("عيب تصنيع / تالف");

  useEffect(() => {
    const sync = () => setRecords(getDamagedGoods());
    window.addEventListener(DAMAGED_GOODS_EVENT, sync);
    return () => window.removeEventListener(DAMAGED_GOODS_EVENT, sync);
  }, []);

  const totals = computeDamagedTotals(records);
  const totalStockValueCost = products.reduce(
    (sum, p) => sum + Math.max(0, p.stock) * Math.max(0, p.cost),
    0,
  );
  const totalStockValueSale = products.reduce(
    (sum, p) => sum + Math.max(0, p.stock) * Math.max(0, p.price),
    0,
  );

  const handleAddStockDamage = (e: React.FormEvent) => {
    e.preventDefault();
    const prod = products.find((p) => p.id === productId);
    const n = Number(qtyStr);
    if (!prod) {
      toast.error("اختر المنتج أولاً");
      return;
    }
    if (!Number.isFinite(n) || n <= 0) {
      toast.error("أدخل كمية صحيحة أكبر من صفر");
      return;
    }
    if (n > prod.stock) {
      toast.error(`الكمية المتاحة فقط ${formatNumber(prod.stock)} ${prod.unit}`);
      return;
    }

    adjustMockStock(prod.id, -n);
    addMockMovement({
      product_id: prod.id,
      movement_type: "out",
      quantity: n,
      reason: `هالك / تالف — ${reason.trim() || "عيب تصنيع"}`,
    });
    addDamagedGood({
      productId: prod.id,
      productName: prod.name,
      quantity: n,
      unitCost: prod.cost,
      unitPrice: prod.price,
      source: "stock_damage",
      reason: reason.trim() || "عيب تصنيع / تالف",
    });

    toast.success(`تم تسجيل هالك (${n} × ${prod.name}) وخصمه من المخزون ورأس المال`);
    setQtyStr("1");
    setReason("عيب تصنيع / تالف");
    setOpenAdd(false);
    void qc.invalidateQueries({ queryKey: ["products"] });
    void qc.invalidateQueries({ queryKey: ["inventory-movements"] });
    void qc.invalidateQueries({ queryKey: ["financial-report"] });
  };

  const handleDelete = (rec: DamagedItemRecord) => {
    deleteDamagedGood(rec.id);
    if (rec.source === "stock_damage") {
      adjustMockStock(rec.productId, rec.quantity);
    }
    toast.success("تم حذف سجل الهالك");
    void qc.invalidateQueries({ queryKey: ["products"] });
    void qc.invalidateQueries({ queryKey: ["financial-report"] });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-extrabold text-foreground flex items-center gap-2">
            <AlertTriangle className="size-4 text-destructive" />
            سجل الهوالك والمنتجات التالفة
          </h3>
          <p className="text-xs text-muted-foreground">
            المرتجعات بسبب عيب تصنيع تُضاف هنا تلقائياً بدون إعادتها للمخزون، وتُخصم تكلفتها من رأس
            المال وصافي الربح.
          </p>
        </div>
        <Button size="sm" onClick={() => setOpenAdd(true)} className="gap-1.5">
          <Plus className="size-4" />
          تسجيل هالك من المخزون
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">إجمالي القطع التالفة</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xl font-black text-destructive num">
              {formatNumber(totals.totalQty)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">
              خسارة التكلفة (تُخصم من رأس المال)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xl font-black text-destructive num">
              <Money value={totals.totalCostLoss} />
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">
              قيمة المخزون الحالي بالتكلفة
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xl font-black text-foreground num">
              <Money value={totalStockValueCost} />
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">
              قيمة المخزون الحالي بسعر البيع
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xl font-black text-primary num">
              <Money value={totalStockValueSale} />
            </p>
          </CardContent>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>المنتج</TableHead>
              <TableHead>المصدر</TableHead>
              <TableHead>الكمية</TableHead>
              <TableHead>التكلفة للوحدة</TableHead>
              <TableHead>خسارة رأس المال</TableHead>
              <TableHead>قيمة البيع</TableHead>
              <TableHead>السبب</TableHead>
              <TableHead>التاريخ</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {records.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="py-10 text-center text-xs text-muted-foreground">
                  لا توجد هوالك أو منتجات تالفة مسجلة حالياً.
                </TableCell>
              </TableRow>
            ) : (
              records.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-bold">{r.productName}</TableCell>
                  <TableCell>
                    <Badge variant={r.source === "return_defect" ? "destructive" : "secondary"}>
                      {r.source === "return_defect"
                        ? `مرتجع عيب تصنيع${r.invoiceNo ? ` #${r.invoiceNo}` : ""}`
                        : "هالك من المخزون"}
                    </Badge>
                  </TableCell>
                  <TableCell className="num font-bold">{formatNumber(r.quantity)}</TableCell>
                  <TableCell className="num">
                    <Money value={r.unitCost} />
                  </TableCell>
                  <TableCell className="num font-bold text-destructive">
                    <Money value={r.totalCostLoss} />
                  </TableCell>
                  <TableCell className="num text-muted-foreground">
                    <Money value={r.totalSaleLoss} />
                  </TableCell>
                  <TableCell className="text-xs">{r.reason}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {formatDateTime(r.created_at)}
                  </TableCell>
                  <TableCell>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-7 text-destructive hover:bg-destructive/10"
                      title="حذف السجل"
                      onClick={() => handleDelete(r)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>

      <Dialog open={openAdd} onOpenChange={setOpenAdd}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>تسجيل هالك / منتج تالف من المخزون</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleAddStockDamage} className="space-y-4">
            <Field label="المنتج">
              <Select value={productId} onValueChange={setProductId}>
                <SelectTrigger>
                  <SelectValue placeholder="اختر المنتج" />
                </SelectTrigger>
                <SelectContent>
                  {products.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name} (المتاح: {formatNumber(p.stock)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="الكمية التالفة">
              <Input
                type="number"
                min="0.01"
                step="any"
                value={qtyStr}
                onChange={(e) => setQtyStr(e.target.value)}
              />
            </Field>
            <Field label="سبب التلف">
              <Input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="مثال: عيب تصنيع / كسر / انتهاء صلاحية"
              />
            </Field>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpenAdd(false)}>
                إلغاء
              </Button>
              <Button type="submit" variant="destructive">
                خصم وتسجيل كهالك
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
