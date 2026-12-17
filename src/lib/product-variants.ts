import { round2, round3 } from "@/lib/pos";

export interface ProductVariant {
  id: string;
  label: string;
  price: number;
  cost?: number;
  stock: number;
  barcode?: string;
}

const KEY = "liv:product-variants-v1";
const SEP = "::";

let cached: Record<string, ProductVariant[]> | null = null;

function readAll(): Record<string, ProductVariant[]> {
  if (typeof window === "undefined") return {};
  if (cached) return cached;
  try {
    const raw = localStorage.getItem(KEY);
    cached = raw ? (JSON.parse(raw) as Record<string, ProductVariant[]>) : {};
    return cached;
  } catch {
    return {};
  }
}

function writeAll(next: Record<string, ProductVariant[]>): void {
  if (typeof window === "undefined") return;
  cached = next;
  localStorage.setItem(KEY, JSON.stringify(next));
  window.dispatchEvent(new CustomEvent("liv:product-variants-updated"));
}

export function getProductVariants(productId: string): ProductVariant[] {
  return readAll()[productId] ?? [];
}

export function saveProductVariants(productId: string, variants: ProductVariant[]): void {
  const all = { ...readAll() };
  const cleaned = variants
    .map((v) => ({
      ...v,
      label: v.label.trim(),
      price: round2(Math.max(0, Number(v.price) || 0)),
      cost: v.cost !== undefined ? round2(Math.max(0, Number(v.cost) || 0)) : undefined,
      stock: round3(Math.max(0, Number(v.stock) || 0)),
      barcode: v.barcode?.trim() || undefined,
    }))
    .filter((v) => v.label.length > 0);

  if (cleaned.length === 0) {
    delete all[productId];
  } else {
    all[productId] = cleaned;
  }
  writeAll(all);
}

export function deleteProductVariants(productId: string): void {
  const all = { ...readAll() };
  if (productId in all) {
    delete all[productId];
    writeAll(all);
  }
}

export function makeVariantCartId(parentProductId: string, variantId: string): string {
  return `${parentProductId}${SEP}${variantId}`;
}

export function parseVariantCartId(
  cartProductId: string,
): { parentProductId: string; variantId: string } | null {
  const idx = cartProductId.indexOf(SEP);
  if (idx === -1) return null;
  const parentProductId = cartProductId.slice(0, idx);
  const variantId = cartProductId.slice(idx + SEP.length);
  if (!parentProductId || !variantId) return null;
  return { parentProductId, variantId };
}

export function adjustVariantStock(
  parentProductId: string,
  variantId: string,
  delta: number,
): void {
  const variants = getProductVariants(parentProductId);
  if (variants.length === 0) return;
  const next = variants.map((v) =>
    v.id === variantId ? { ...v, stock: round3(Math.max(0, v.stock + delta)) } : v,
  );
  saveProductVariants(parentProductId, next);
}

/** Finds a product variant by exact barcode scan across all products. */
export function findVariantByBarcode(
  barcode: string,
): { parentProductId: string; variant: ProductVariant } | null {
  const q = barcode.trim();
  if (!q) return null;
  const all = readAll();
  for (const [parentProductId, list] of Object.entries(all)) {
    const hit = list.find((v) => v.barcode && v.barcode.trim() === q);
    if (hit) return { parentProductId, variant: hit };
  }
  return null;
}
