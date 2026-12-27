import { syncSnapshotToDesktopDisk } from "@/lib/desktop-bridge";
import type { Product } from "@/lib/catalog";
import { getStoredMockUser } from "@/lib/mock-auth";
import { getMockProducts, saveMockProducts } from "@/lib/mock-data";
import { round3, type CartLine } from "@/lib/pos";

export interface ProductStockSplit {
  displayStock: number;
  warehouseStock: number;
  totalStock: number;
}

export interface CartStockIssue {
  productId: string;
  name: string;
  unit: string;
  requestedQty: number;
  displayStock: number;
  warehouseStock: number;
  totalStock: number;
  shortFromDisplay: number;
  shortFromTotal: number;
  issueType: "needs_transfer" | "needs_supply";
}

const STORAGE_KEY = "liv:stock-locations-v1";
export const STOCK_LOCATIONS_EVENT = "liv:stock-locations-updated";

interface StoredProductSplit {
  displayStock: number;
  warehouseStock: number;
  /** Target total after a sale/supply while the product query may still be stale. */
  expectedTotalStock?: number;
  /** Last product total observed before the pending source update. */
  previousObservedStock?: number;
}

type StoredSplitMap = Record<string, StoredProductSplit>;

function readMap(): StoredSplitMap {
  if (typeof window === "undefined") return {};

  let raw: string | null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch (error) {
    throw new Error("تعذر قراءة توزيع مخزون المعروض والمخزن.", { cause: error });
  }
  if (raw === null) return {};

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error("بيانات توزيع المخزون تالفة. تم إيقاف عمليات التحويل والبيع المرتبطة بالتوزيع حتى تُستعاد بيانات سليمة.", { cause: error });
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("تنسيق توزيع المخزون غير صالح؛ لن يتم اعتباره مخزنًا فارغًا.");
  }

  for (const [productId, value] of Object.entries(parsed)) {
    if (!productId || !value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("يوجد سجل توزيع مخزون غير صالح.");
    }
    const split = value as Record<string, unknown>;
    const requiredValid =
      typeof split.displayStock === "number" &&
      Number.isFinite(split.displayStock) &&
      split.displayStock >= 0 &&
      typeof split.warehouseStock === "number" &&
      Number.isFinite(split.warehouseStock) &&
      split.warehouseStock >= 0;
    const optionalValid = ["expectedTotalStock", "previousObservedStock"].every((key) => {
      const candidate = split[key];
      return candidate === undefined ||
        (typeof candidate === "number" && Number.isFinite(candidate) && candidate >= 0);
    });
    if (!requiredValid || !optionalValid) {
      throw new Error(`بيانات توزيع المخزون للمنتج ${productId} غير صالحة.`);
    }
  }

  return parsed as StoredSplitMap;
}

function writeMap(map: StoredSplitMap) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
    void syncSnapshotToDesktopDisk();
  } catch (error) {
    throw new Error("تعذر حفظ توزيع مخزون المعروض والمخزن.", { cause: error });
  }
  window.dispatchEvent(new CustomEvent(STOCK_LOCATIONS_EVENT));
}

function syncMockProductTotalStock(productId: string, totalStock: number) {
  if (!getStoredMockUser()) return;
  const products = getMockProducts();
  const idx = products.findIndex((p) => p.id === productId);
  if (idx === -1) return;
  const next = products.map((p) => (p.id === productId ? { ...p, stock: round3(totalStock) } : p));
  saveMockProducts(next);
}

/**
 * Returns the split between Display (المعروض في المحل) and Warehouse (المخزن).
 * Defaults to all existing product stock in Display if no split was configured yet.
 */
function applyTotalStockDelta(
  displayStock: number,
  warehouseStock: number,
  delta: number,
): { displayStock: number; warehouseStock: number } {
  if (delta > 0) {
    return { displayStock: round3(displayStock + delta), warehouseStock };
  }
  let remaining = Math.abs(delta);
  const fromDisplay = Math.min(displayStock, remaining);
  displayStock = round3(displayStock - fromDisplay);
  remaining = round3(remaining - fromDisplay);
  const fromWarehouse = Math.min(warehouseStock, remaining);
  warehouseStock = round3(warehouseStock - fromWarehouse);
  return { displayStock, warehouseStock };
}

/**
 * Returns the split between Display (المعروض في المحل) and Warehouse (المخزن).
 * A pending expected total prevents a stale React Query product object from undoing
 * a just-completed sale or supply before the refreshed product record arrives.
 */
export function getProductStockSplit(product: Pick<Product, "id" | "stock">): ProductStockSplit {
  const map = readMap();
  const saved = map[product.id];
  const actualTotal = Math.max(0, round3(product.stock));
  if (!saved) {
    return { displayStock: actualTotal, warehouseStock: 0, totalStock: actualTotal };
  }

  let displayStock = Math.max(0, round3(saved.displayStock));
  let warehouseStock = Math.max(0, round3(saved.warehouseStock));
  const savedTotal = round3(displayStock + warehouseStock);
  let diff = round3(actualTotal - savedTotal);
  const hasPendingSourceUpdate =
    saved.expectedTotalStock !== undefined && saved.previousObservedStock !== undefined;

  if (hasPendingSourceUpdate) {
    const expected = round3(saved.expectedTotalStock ?? savedTotal);
    const previous = round3(saved.previousObservedStock ?? actualTotal);
    if (Math.abs(actualTotal - expected) <= 0.0001) {
      // The refreshed product query now contains the source update. Clear the marker.
      delete saved.expectedTotalStock;
      delete saved.previousObservedStock;
      map[product.id] = { displayStock, warehouseStock };
      writeMap(map);
      diff = 0;
    } else if (Math.abs(actualTotal - previous) <= 0.0001) {
      // The product query is stale; preserve the newer split until it refreshes.
      diff = 0;
    } else {
      // Another stock change landed before the expected value was observed.
      diff = round3(actualTotal - expected);
      const adjusted = applyTotalStockDelta(displayStock, warehouseStock, diff);
      displayStock = adjusted.displayStock;
      warehouseStock = adjusted.warehouseStock;
      map[product.id] = { displayStock, warehouseStock };
      writeMap(map);
      diff = 0;
    }
  } else if (Math.abs(diff) > 0.0001) {
    const adjusted = applyTotalStockDelta(displayStock, warehouseStock, diff);
    displayStock = adjusted.displayStock;
    warehouseStock = adjusted.warehouseStock;
    map[product.id] = { displayStock, warehouseStock };
    writeMap(map);
  }

  return {
    displayStock,
    warehouseStock,
    totalStock: round3(displayStock + warehouseStock),
  };
}

/** Saves explicit Display and Warehouse quantities for a product. */
export function setProductStockSplit(
  productId: string,
  split: { displayStock: number; warehouseStock: number },
  stockSync?: { observedProductStock?: number; expectedTotalStock?: number },
): ProductStockSplit {
  const displayStock = Math.max(0, round3(split.displayStock));
  const warehouseStock = Math.max(0, round3(split.warehouseStock));
  const totalStock = round3(displayStock + warehouseStock);
  const map = readMap();
  const mockProduct = getMockProducts().find((product) => product.id === productId);
  const observedProductStock =
    stockSync?.observedProductStock ??
    map[productId]?.previousObservedStock ??
    Number(mockProduct?.stock ?? totalStock);
  map[productId] = {
    displayStock,
    warehouseStock,
    expectedTotalStock: stockSync?.expectedTotalStock ?? totalStock,
    previousObservedStock: Math.max(0, round3(observedProductStock)),
  };
  writeMap(map);
  syncMockProductTotalStock(productId, totalStock);
  return { displayStock, warehouseStock, totalStock };
}

/** Transfers stock from Warehouse (المخزن) to Display (المعروض في المحل). */
export function transferWarehouseToDisplay(
  product: Pick<Product, "id" | "stock">,
  qty: number,
): { transferred: number; split: ProductStockSplit } {
  const current = getProductStockSplit(product);
  const amount = Math.max(0, Math.min(round3(qty), current.warehouseStock));
  if (amount <= 0) return { transferred: 0, split: current };
  const split = setProductStockSplit(
    product.id,
    {
      displayStock: round3(current.displayStock + amount),
      warehouseStock: round3(current.warehouseStock - amount),
    },
    { observedProductStock: product.stock, expectedTotalStock: current.totalStock },
  );
  return { transferred: amount, split };
}

/** Adds new external supply (توريد جديد) directly into Display or Warehouse. */
export function addExternalSupply(
  product: Pick<Product, "id" | "stock">,
  qty: number,
  target: "display" | "warehouse",
): ProductStockSplit {
  const current = getProductStockSplit(product);
  const amount = Math.max(0, round3(qty));
  if (amount <= 0) return current;
  const nextDisplay =
    target === "display" ? round3(current.displayStock + amount) : current.displayStock;
  const nextWarehouse =
    target === "warehouse" ? round3(current.warehouseStock + amount) : current.warehouseStock;
  return setProductStockSplit(
    product.id,
    { displayStock: nextDisplay, warehouseStock: nextWarehouse },
    {
      observedProductStock: product.stock,
      expectedTotalStock: round3(nextDisplay + nextWarehouse),
    },
  );
}

/** Deducts sold quantities from Display stock after completing a sale. */
export function deductDisplayStockAfterSale(
  lines: CartLine[],
  products: Pick<Product, "id" | "stock">[],
) {
  const byId = new Map(products.map((product) => [product.id, product]));
  const quantitiesByProduct = new Map<string, number>();
  for (const line of lines) {
    if (line.productId.startsWith("custom-") || line.productId.startsWith("service-")) continue;
    quantitiesByProduct.set(
      line.productId,
      round3((quantitiesByProduct.get(line.productId) ?? 0) + Number(line.quantity || 0)),
    );
  }

  for (const [productId, quantity] of quantitiesByProduct) {
    const product = byId.get(productId);
    if (!product || quantity <= 0) continue;
    const current = getProductStockSplit(product);
    const fromDisplay = Math.min(current.displayStock, quantity);
    const fromWarehouse = Math.min(current.warehouseStock, round3(quantity - fromDisplay));
    const remaining = round3(quantity - fromDisplay - fromWarehouse);
    if (remaining > 0.0001) {
      throw new Error(`الكمية المباعة من الصنف تتجاوز إجمالي المخزون المتاح: ${productId}`);
    }
    setProductStockSplit(
      productId,
      {
        displayStock: round3(current.displayStock - fromDisplay),
        warehouseStock: round3(current.warehouseStock - fromWarehouse),
      },
      {
        observedProductStock: product.stock,
        expectedTotalStock: Math.max(0, round3(current.totalStock - quantity)),
      },
    );
  }
}

/**
 * Validates cart quantities grouped by productId against total available stock
 * (Display + Warehouse). Batches stored in the warehouse can be sold directly
 * without blocking the cashier with a manual transfer popup.
 */
export function validateCartStockLocations(
  lines: CartLine[],
  products: Pick<Product, "id" | "name" | "unit" | "stock">[],
): { ok: boolean; issues: CartStockIssue[] } {
  const byId = new Map(products.map((p) => [p.id, p]));
  const grouped = new Map<string, { line: CartLine; totalQty: number }>();

  for (const line of lines) {
    if (line.productId.startsWith("custom-") || line.productId.startsWith("service-")) continue;
    const prev = grouped.get(line.productId);
    if (prev) {
      prev.totalQty = round3(prev.totalQty + line.quantity);
    } else {
      grouped.set(line.productId, { line, totalQty: round3(line.quantity) });
    }
  }

  const issues: CartStockIssue[] = [];

  for (const { line, totalQty } of grouped.values()) {
    const prod = byId.get(line.productId);
    const split = prod
      ? getProductStockSplit(prod)
      : {
          displayStock: Math.max(0, line.stock),
          warehouseStock: 0,
          totalStock: Math.max(0, line.stock),
        };

    // Only block checkout when TOTAL stock (display + warehouse) is truly insufficient
    if (totalQty > split.totalStock) {
      const shortFromDisplay = Math.max(0, round3(totalQty - split.displayStock));
      const shortFromTotal = Math.max(0, round3(totalQty - split.totalStock));
      issues.push({
        productId: line.productId,
        name: line.name,
        unit: line.unit,
        requestedQty: totalQty,
        displayStock: split.displayStock,
        warehouseStock: split.warehouseStock,
        totalStock: split.totalStock,
        shortFromDisplay,
        shortFromTotal,
        issueType: "needs_supply",
      });
    }
  }

  return { ok: issues.length === 0, issues };
}
