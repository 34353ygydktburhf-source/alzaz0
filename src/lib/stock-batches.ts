import { syncSnapshotToDesktopDisk } from "@/lib/desktop-bridge";
import { round2, round3 } from "@/lib/pos";

export interface StockBatch {
  id: string;
  productId: string;
  label: string;
  quantity: number;
  sellPrice: number;
  costPrice: number;
  createdAt: string;
}

export interface BatchAllocation {
  batchId: string | null;
  batchLabel?: string;
  quantity: number;
  sellPrice: number;
  costPrice: number;
}

const STORAGE_KEY = "liv:stock-batches-v1";
export const STOCK_BATCHES_EVENT = "liv:stock-batches-updated";

function readAll(): StockBatch[] {
  if (typeof window === "undefined") return [];

  let raw: string | null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch (error) {
    throw new Error("تعذر قراءة سجل دفعات المخزون المحلي.", { cause: error });
  }
  if (raw === null) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error("بيانات دفعات المخزون تالفة. تم إيقاف عمليات الدفعات حتى تُستعاد بيانات سليمة.", { cause: error });
  }
  if (!Array.isArray(parsed)) {
    throw new Error("تنسيق سجل دفعات المخزون غير صالح؛ لن يتم التعامل معه كسجل فارغ.");
  }

  const valid = parsed.every((entry): entry is StockBatch => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
    const batch = entry as Record<string, unknown>;
    return (
      typeof batch.id === "string" && batch.id.length > 0 &&
      typeof batch.productId === "string" && batch.productId.length > 0 &&
      typeof batch.label === "string" &&
      typeof batch.createdAt === "string" && batch.createdAt.length > 0 &&
      typeof batch.quantity === "number" && Number.isFinite(batch.quantity) && batch.quantity >= 0 &&
      typeof batch.sellPrice === "number" && Number.isFinite(batch.sellPrice) && batch.sellPrice >= 0 &&
      typeof batch.costPrice === "number" && Number.isFinite(batch.costPrice) && batch.costPrice >= 0
    );
  });
  if (!valid) {
    throw new Error("يوجد سجل دفعة مخزون غير صالح. أوقِفنا تعديل الدفعات بدل تجاهلها أو فقد بياناتها.");
  }
  return parsed;
}

function writeAll(list: StockBatch[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    void syncSnapshotToDesktopDisk();
  } catch (error) {
    throw new Error("تعذر حفظ دفعات المخزون محليًا.", { cause: error });
  }
  window.dispatchEvent(new CustomEvent(STOCK_BATCHES_EVENT));
}

/** Returns all active batches (qty > 0) for a product ordered newest-first (LIFO). */
export function getProductBatchesLIFO(productId: string): StockBatch[] {
  return readAll()
    .filter((b) => b.productId === productId && Number(b.quantity) > 0.0001)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}

export function getAllStockBatches(): StockBatch[] {
  return readAll();
}

/** Creates a new warehouse batch with its own quantity, sell price, and cost price. */
export function addStockBatch(input: {
  productId: string;
  quantity: number;
  sellPrice: number;
  costPrice: number;
  label?: string;
}): StockBatch {
  const all = readAll();
  const existingForProduct = all.filter((b) => b.productId === input.productId).length;
  const batch: StockBatch = {
    id: `batch-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    productId: input.productId,
    label: input.label?.trim() || `دفعة #${existingForProduct + 1}`,
    quantity: Math.max(0, round3(input.quantity)),
    sellPrice: Math.max(0, round2(input.sellPrice)),
    costPrice: Math.max(0, round2(input.costPrice)),
    createdAt: new Date().toISOString(),
  };
  writeAll([batch, ...all]);
  return batch;
}

/** Deletes a batch by id and returns the deleted batch (or null). */
export function deleteStockBatch(batchId: string): StockBatch | null {
  const all = readAll();
  const target = all.find((b) => b.id === batchId) ?? null;
  if (!target) return null;
  writeAll(all.filter((b) => b.id !== batchId));
  return target;
}

/**
 * Allocates `requestedQty` from active product batches using LIFO (newest batch first).
 * If batches don't cover the full quantity, the remainder falls back to the product's
 * base sell/cost price with `batchId: null`.
 */
export function allocateFromBatchesLIFO(
  productId: string,
  requestedQty: number,
  fallbackSellPrice: number,
  fallbackCostPrice: number,
): BatchAllocation[] {
  const qtyNeeded = round3(Math.max(0, requestedQty));
  if (qtyNeeded <= 0) return [];

  const batches = getProductBatchesLIFO(productId);
  if (batches.length === 0) {
    return [
      {
        batchId: null,
        quantity: qtyNeeded,
        sellPrice: round2(fallbackSellPrice),
        costPrice: round2(fallbackCostPrice),
      },
    ];
  }

  let remaining = qtyNeeded;
  const allocations: BatchAllocation[] = [];

  for (const b of batches) {
    if (remaining <= 0.0001) break;
    const take = round3(Math.min(b.quantity, remaining));
    if (take > 0) {
      allocations.push({
        batchId: b.id,
        batchLabel: b.label,
        quantity: take,
        sellPrice: round2(b.sellPrice),
        costPrice: round2(b.costPrice),
      });
      remaining = round3(remaining - take);
    }
  }

  if (remaining > 0.0001) {
    allocations.push({
      batchId: null,
      quantity: remaining,
      sellPrice: round2(fallbackSellPrice),
      costPrice: round2(fallbackCostPrice),
    });
  }

  return allocations;
}

/**
 * Deducts sold quantities from specific batches (or LIFO if batchId is not specified).
 * Empty batches remain as historical records with zero quantity.
 */
export function deductBatchesAfterSale(
  items: { productId: string; quantity: number; batchId?: string | null }[],
): void {
  const all = readAll();
  if (all.length === 0) return;

  let changed = false;
  const next = all.map((b) => ({ ...b }));

  for (const item of items) {
    if (!item.productId || item.productId.startsWith("custom-") || item.productId.startsWith("service-")) {
      continue;
    }
    let remaining = round3(Math.max(0, item.quantity));
    if (remaining <= 0) continue;

    if (item.batchId) {
      const target = next.find((b) => b.id === item.batchId);
      if (target && target.quantity > 0) {
        const take = round3(Math.min(target.quantity, remaining));
        target.quantity = round3(Math.max(0, target.quantity - take));
        remaining = round3(remaining - take);
        changed = true;
      }
    }

    if (remaining > 0.0001) {
      const candidates = next
        .filter((b) => b.productId === item.productId && b.quantity > 0.0001)
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
      for (const b of candidates) {
        if (remaining <= 0.0001) break;
        const take = round3(Math.min(b.quantity, remaining));
        b.quantity = round3(Math.max(0, b.quantity - take));
        remaining = round3(remaining - take);
        changed = true;
      }
    }
  }

  if (changed) {
    writeAll(next);
  }
}

/** Restores returned/deleted invoice quantity to its original historical batch. */
export function restoreBatchQuantity(
  productId: string,
  quantity: number,
  batchId?: string | null,
  metadata: { label?: string; sellPrice?: number; costPrice?: number; createdAt?: string } = {},
): void {
  const qty = round3(Math.max(0, quantity));
  if (!productId || qty <= 0) return;

  const next = readAll().map((batch) => ({ ...batch }));
  let target = batchId ? next.find((batch) => batch.id === batchId) : undefined;

  if (!target && batchId) {
    target = {
      id: batchId,
      productId,
      label: metadata.label?.trim() || `دفعة مستعادة ${batchId.slice(-8)}`,
      quantity: 0,
      sellPrice: Math.max(0, round2(Number(metadata.sellPrice) || 0)),
      costPrice: Math.max(0, round2(Number(metadata.costPrice) || 0)),
      createdAt: metadata.createdAt || new Date().toISOString(),
    };
    next.push(target);
  }

  if (!target) {
    target = next
      .filter((batch) => batch.productId === productId && batch.quantity > 0.0001)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))[0];
  }
  if (!target) return;

  target.quantity = round3(target.quantity + qty);
  writeAll(next);
}
