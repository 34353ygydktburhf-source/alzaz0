import { syncSnapshotToDesktopDisk } from "@/lib/desktop-bridge";

import { round2 } from "@/lib/pos";
const round3 = (n: number) => Math.round(n * 1000) / 1000;

export type DamagedSource = "return_defect" | "stock_damage";

export interface DamagedItemRecord {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  unitCost: number;
  unitPrice: number;
  totalCostLoss: number;
  totalSaleLoss: number;
  source: DamagedSource;
  reason: string;
  invoiceNo?: number;
  returnId?: string;
  created_at: string;
}

const STORAGE_KEY = "liv:damaged-goods-v1";
export const DAMAGED_GOODS_EVENT = "liv:damaged-goods-updated";

export function isDefectReason(reason: string): boolean {
  const s = reason.trim().toLowerCase();
  if (!s) return false;
  return [
    "عيب تصنيع",
    "تالف",
    "هالك",
    "مكسور",
    "بايظ",
    "عطل",
    "خربان",
    "معيب",
    "defect",
    "damaged",
  ].some((kw) => s.includes(kw));
}

export function getDamagedGoods(): DamagedItemRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DamagedItemRecord[]) : [];
  } catch {
    return [];
  }
}

function saveDamagedGoods(list: DamagedItemRecord[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    window.dispatchEvent(new CustomEvent(DAMAGED_GOODS_EVENT));
    void syncSnapshotToDesktopDisk();
  } catch (error) {
    throw new Error("تعذر حفظ سجل الهالك والتالف محليًا.", { cause: error });
  }
}

export function addDamagedGood(input: {
  productId: string;
  productName: string;
  quantity: number;
  unitCost: number;
  unitPrice: number;
  source: DamagedSource;
  reason: string;
  invoiceNo?: number;
  returnId?: string;
}): DamagedItemRecord {
  const qty = Math.max(0, round3(Number(input.quantity) || 0));
  const unitCost = Math.max(0, round2(Number(input.unitCost) || 0));
  const unitPrice = Math.max(0, round2(Number(input.unitPrice) || 0));

  const record: DamagedItemRecord = {
    id: `dmg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    productId: input.productId,
    productName: input.productName,
    quantity: qty,
    unitCost,
    unitPrice,
    totalCostLoss: round2(qty * unitCost),
    totalSaleLoss: round2(qty * unitPrice),
    source: input.source,
    reason: input.reason.trim() || "عيب تصنيع / تالف",
    invoiceNo: input.invoiceNo,
    returnId: input.returnId,
    created_at: new Date().toISOString(),
  };

  saveDamagedGoods([record, ...getDamagedGoods()]);
  return record;
}

export function deleteDamagedGood(id: string): void {
  saveDamagedGoods(getDamagedGoods().filter((d) => d.id !== id));
}

/**
 * Removes damage entries created by one specific return. Older records did not
 * carry a returnId, so an exact invoice/reason/product/quantity match is used only
 * when the complete candidate set is unambiguous.
 */
export function deleteDamagedGoodsForReturn(
  returnId: string,
  fallback?: {
    invoiceNo: number;
    reason: string;
    items: Array<{ productId: string; quantity: number }>;
  },
): DamagedItemRecord[] {
  const current = getDamagedGoods();
  let removed = current.filter((d) => d.source === "return_defect" && d.returnId === returnId);

  if (removed.length === 0 && fallback && fallback.items.length > 0) {
    const candidates = current.filter(
      (d) =>
        d.source === "return_defect" &&
        d.invoiceNo === fallback.invoiceNo &&
        d.reason === fallback.reason,
    );
    const key = (item: { productId: string; quantity: number }) =>
      `${item.productId}:${round3(Number(item.quantity) || 0)}`;
    const expected = fallback.items.map(key).sort();
    const actual = candidates.map((item) => key({
      productId: item.productId,
      quantity: item.quantity,
    })).sort();
    if (
      expected.length === actual.length &&
      expected.every((value, index) => value === actual[index])
    ) {
      removed = candidates;
    }
  }

  if (removed.length > 0) {
    const removedIds = new Set(removed.map((d) => d.id));
    saveDamagedGoods(current.filter((d) => !removedIds.has(d.id)));
  }
  return removed;
}

/** Clears defective-return damage entries when all invoices are reset. */
export function clearDefectReturnDamage(): number {
  const current = getDamagedGoods();
  const next = current.filter((d) => d.source !== "return_defect");
  const removed = current.length - next.length;
  if (removed > 0) saveDamagedGoods(next);
  return removed;
}

/** Removes all defect-return damage entries belonging to a deleted invoice. */
export function deleteDamagedGoodsForInvoice(invoiceNo: number): DamagedItemRecord[] {
  const current = getDamagedGoods();
  const removed = current.filter(
    (d) => d.source === "return_defect" && d.invoiceNo === invoiceNo,
  );
  if (removed.length > 0) {
    const removedIds = new Set(removed.map((d) => d.id));
    saveDamagedGoods(current.filter((d) => !removedIds.has(d.id)));
  }
  return removed;
}

export function computeDamagedTotals(list: DamagedItemRecord[] = getDamagedGoods()): {
  totalQty: number;
  totalCostLoss: number;
  totalSaleLoss: number;
  count: number;
} {
  let totalQty = 0;
  let totalCostLoss = 0;
  let totalSaleLoss = 0;
  for (const d of list) {
    totalQty += Number(d.quantity) || 0;
    totalCostLoss += Number(d.totalCostLoss) || 0;
    totalSaleLoss += Number(d.totalSaleLoss) || 0;
  }
  return {
    totalQty: round3(totalQty),
    totalCostLoss: round2(totalCostLoss),
    totalSaleLoss: round2(totalSaleLoss),
    count: list.length,
  };
}
