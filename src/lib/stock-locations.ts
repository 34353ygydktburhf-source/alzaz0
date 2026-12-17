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

type StoredSplitMap = Record<string, { displayStock: number; warehouseStock: number }>;

function readMap(): StoredSplitMap {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as StoredSplitMap) : {};
  } catch {
    return {};
  }
}

function writeMap(map: StoredSplitMap) {
  if (typeof window === "undefined") return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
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
  const diff = round3(actualTotal - savedTotal);
  if (Math.abs(diff) > 0.0001) {
    if (diff > 0) {
      displayStock = round3(displayStock + diff);
    } else {
      let toDeduct = Math.abs(diff);
      const fromDisplay = Math.min(displayStock, toDeduct);
      displayStock = round3(displayStock - fromDisplay);
      toDeduct = round3(toDeduct - fromDisplay);
      warehouseStock = Math.max(0, round3(warehouseStock - toDeduct));
    }
    // Keep stored split in sync when reconciled (self-healing)
    if (typeof window !== "undefined") {
      try {
        map[product.id] = { displayStock, warehouseStock };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
      } catch {
        // ignore storage errors
      }
    }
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
): ProductStockSplit {
  const displayStock = Math.max(0, round3(split.displayStock));
  const warehouseStock = Math.max(0, round3(split.warehouseStock));
  const totalStock = round3(displayStock + warehouseStock);
  const map = readMap();
  map[productId] = { displayStock, warehouseStock };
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
  const split = setProductStockSplit(product.id, {
    displayStock: round3(current.displayStock + amount),
    warehouseStock: round3(current.warehouseStock - amount),
  });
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
  return setProductStockSplit(product.id, {
    displayStock:
      target === "display" ? round3(current.displayStock + amount) : current.displayStock,
    warehouseStock:
      target === "warehouse" ? round3(current.warehouseStock + amount) : current.warehouseStock,
  });
}

/** Deducts sold quantities from Display stock after completing a sale. */
export function deductDisplayStockAfterSale(
  lines: CartLine[],
  products: Pick<Product, "id" | "stock">[],
) {
  const byId = new Map(products.map((p) => [p.id, p]));
  for (const line of lines) {
    if (line.productId.startsWith("custom-") || line.productId.startsWith("service-")) continue;
    const prod = byId.get(line.productId);
    if (!prod) continue;
    const current = getProductStockSplit(prod);
    const nextDisplay = Math.max(0, round3(current.displayStock - line.quantity));
    setProductStockSplit(prod.id, {
      displayStock: nextDisplay,
      warehouseStock: current.warehouseStock,
    });
  }
}

/** Validates every cart line against Display vs Warehouse stock. */
export function validateCartStockLocations(
  lines: CartLine[],
  products: Pick<Product, "id" | "name" | "unit" | "stock">[],
): { ok: boolean; issues: CartStockIssue[] } {
  const byId = new Map(products.map((p) => [p.id, p]));
  const issues: CartStockIssue[] = [];

  for (const line of lines) {
    if (line.productId.startsWith("custom-") || line.productId.startsWith("service-")) continue;
    const prod = byId.get(line.productId);
    const split = prod
      ? getProductStockSplit(prod)
      : {
          displayStock: Math.max(0, line.stock),
          warehouseStock: 0,
          totalStock: Math.max(0, line.stock),
        };

    if (line.quantity > split.displayStock) {
      const shortFromDisplay = round3(line.quantity - split.displayStock);
      const shortFromTotal = Math.max(0, round3(line.quantity - split.totalStock));
      issues.push({
        productId: line.productId,
        name: line.name,
        unit: line.unit,
        requestedQty: line.quantity,
        displayStock: split.displayStock,
        warehouseStock: split.warehouseStock,
        totalStock: split.totalStock,
        shortFromDisplay,
        shortFromTotal,
        issueType: line.quantity <= split.totalStock ? "needs_transfer" : "needs_supply",
      });
    }
  }

  return { ok: issues.length === 0, issues };
}
