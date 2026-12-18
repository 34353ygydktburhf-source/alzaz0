/**
 * Point-of-sale rules shared by the sale screen. The database re-checks every rule on checkout;
 * these mirror them so the cashier sees problems before paying.
 */
import type { AppRole } from "@/lib/navigation";

export type PaymentMethod = "cash" | "card" | "wallet" | "instapay" | "transfer" | "credit";

export const PAYMENT_METHODS: PaymentMethod[] = [
  "cash",
  "card",
  "wallet",
  "instapay",
  "transfer",
  "credit",
];

/** Payment methods that represent money actually received (not customer credit). */
export type ReceivedPaymentMethod = Exclude<PaymentMethod, "credit">;

/** The current Supabase RPC enum has no separate InstaPay or bank-transfer values. */
export type SupabasePaymentMethod = "cash" | "card" | "wallet" | "credit";

export function asReceivedPaymentMethod(method: PaymentMethod): ReceivedPaymentMethod {
  if (method === "credit") throw new Error("لا يمكن تسجيل الآجل كدفعة محصلة");
  return method;
}

/** Keep electronic transfers out of the cash ledger until the database supports dedicated rails. */
export function toSupabasePaymentMethod(method: PaymentMethod): SupabasePaymentMethod {
  return method === "instapay" || method === "transfer" ? "card" : method;
}

export const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  cash: "نقدي (الدرج)",
  card: "بطاقة بنكية",
  wallet: "فودافون كاش",
  instapay: "إنستا باي",
  transfer: "تحويل بنكي",
  credit: "آجل على العميل",
};

export interface PaymentStyleMeta {
  code: string;
  cardClass: string;
  activeCardClass: string;
  iconBgClass: string;
  badgeClass: string;
  textClass: string;
}

export const PAYMENT_STYLES: Record<PaymentMethod, PaymentStyleMeta> = {
  cash: {
    code: "CASH",
    cardClass:
      "border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10",
    activeCardClass:
      "border-emerald-600 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-500/40",
    iconBgClass: "bg-emerald-600 text-white",
    badgeClass: "bg-emerald-600 text-white",
    textClass: "text-emerald-700 dark:text-emerald-300",
  },
  card: {
    code: "CARD",
    cardClass:
      "border-blue-500/30 bg-blue-500/5 text-blue-700 dark:text-blue-300 hover:bg-blue-500/10",
    activeCardClass:
      "border-blue-600 bg-blue-500/15 text-blue-700 dark:text-blue-300 ring-1 ring-blue-500/40",
    iconBgClass: "bg-blue-600 text-white",
    badgeClass: "bg-blue-600 text-white",
    textClass: "text-blue-700 dark:text-blue-300",
  },
  wallet: {
    code: "VFC",
    cardClass: "border-red-500/30 bg-red-500/5 text-red-700 dark:text-red-300 hover:bg-red-500/10",
    activeCardClass:
      "border-red-600 bg-red-500/15 text-red-700 dark:text-red-300 ring-1 ring-red-500/40",
    iconBgClass: "bg-red-600 text-white",
    badgeClass: "bg-red-600 text-white",
    textClass: "text-red-700 dark:text-red-300",
  },
  instapay: {
    code: "IPN",
    cardClass:
      "border-purple-500/30 bg-purple-500/5 text-purple-700 dark:text-purple-300 hover:bg-purple-500/10",
    activeCardClass:
      "border-purple-600 bg-gradient-to-l from-purple-600/15 to-indigo-600/15 text-purple-700 dark:text-purple-300 ring-1 ring-purple-500/40",
    iconBgClass: "bg-purple-600 text-white",
    badgeClass: "bg-purple-600 text-white",
    textClass: "text-purple-700 dark:text-purple-300",
  },
  transfer: {
    code: "BANK",
    cardClass:
      "border-cyan-500/30 bg-cyan-500/5 text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/10",
    activeCardClass:
      "border-cyan-600 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 ring-1 ring-cyan-500/40",
    iconBgClass: "bg-cyan-600 text-white",
    badgeClass: "bg-cyan-600 text-white",
    textClass: "text-cyan-700 dark:text-cyan-300",
  },
  credit: {
    code: "DUE",
    cardClass:
      "border-amber-500/30 bg-amber-500/5 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10",
    activeCardClass:
      "border-amber-600 bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-1 ring-amber-500/40",
    iconBgClass: "bg-amber-600 text-white",
    badgeClass: "bg-amber-600 text-white",
    textClass: "text-amber-700 dark:text-amber-300",
  },
};

/** Used when the store has not saved its own limit yet. */
export const DEFAULT_CASHIER_MAX_DISCOUNT_PERCENT = 10;

export interface CartLine {
  productId: string;
  name: string;
  unit: string;
  price: number;
  originalPrice?: number;
  cost?: number;
  batchId?: string | null;
  batchLabel?: string;
  quantity: number;
  stock: number;
}

export interface SellableProduct {
  id: string;
  name: string;
  barcode: string | null;
  unit: string;
  price: number;
  originalPrice?: number;
  stock: number;
  is_active: boolean;
  category_id?: string | null;
}

export type DiscountMode = "amount" | "percent";
export interface DiscountInput {
  mode: DiscountMode;
  value: number;
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;

export function isWeightUnit(unit: string | null | undefined): boolean {
  const u = (unit ?? "").trim().toLowerCase();
  return u === "كيلو" || u === "كجم" || u === "كيلوجرام" || u === "kg";
}

export function weightFromAmount(amount: number, pricePerKilo: number): number {
  if (
    !Number.isFinite(amount) ||
    !Number.isFinite(pricePerKilo) ||
    amount <= 0 ||
    pricePerKilo <= 0
  )
    return 0;
  return round3(amount / pricePerKilo);
}

export function lineTotal(line: Pick<CartLine, "price" | "quantity">): number {
  return round2(line.price * line.quantity);
}

export function cartSubtotal(lines: CartLine[]): number {
  return round2(lines.reduce((sum, l) => sum + lineTotal(l), 0));
}

/** Normalizes a requested money discount against the rounded cart subtotal. */
export function calculateSaleTotals(
  lines: CartLine[],
  requestedDiscount: number,
): { subtotal: number; discount: number; total: number } {
  const subtotal = cartSubtotal(lines);
  const safeDiscount = Number.isFinite(requestedDiscount) ? requestedDiscount : 0;
  const discount = round2(Math.min(subtotal, Math.max(0, safeDiscount)));
  return { subtotal, discount, total: round2(subtotal - discount) };
}

export function cartCount(lines: CartLine[]): number {
  return lines.reduce((sum, l) => sum + l.quantity, 0);
}

/** Discount in money, never below 0 or above the subtotal. */
export function discountAmount(subtotal: number, discount: DiscountInput | null): number {
  if (!discount || !Number.isFinite(discount.value) || discount.value <= 0) return 0;
  const raw = discount.mode === "percent" ? (subtotal * discount.value) / 100 : discount.value;
  return round2(Math.min(Math.max(raw, 0), subtotal));
}

export function canDiscountWithoutLimit(roles: AppRole[]): boolean {
  return roles.includes("admin") || roles.includes("manager");
}

/** Largest discount (in money) a cashier may give on this subtotal. */
export function maxCashierDiscount(subtotal: number, maxPercent: number): number {
  return round2((subtotal * maxPercent) / 100);
}

/** Managers and admins may discount up to the full subtotal; cashiers up to the store limit. */
export function isDiscountAllowed(
  roles: AppRole[],
  subtotal: number,
  discount: number,
  maxPercent: number,
): boolean {
  if (discount < 0 || discount > subtotal) return false;
  if (discount === 0 || canDiscountWithoutLimit(roles)) return true;
  return discount <= maxCashierDiscount(subtotal, maxPercent);
}

/** What the customer pays now, and the change for cash. Credit sales are paid later. */
export function paymentBreakdown(method: PaymentMethod, total: number, cashGiven: number) {
  if (method === "credit") return { paid: 0, change: 0, due: total, enough: true };
  if (method === "cash") {
    const paid = round2(cashGiven);
    return { paid, change: round2(Math.max(paid - total, 0)), due: 0, enough: paid >= total };
  }
  return { paid: total, change: 0, due: 0, enough: true };
}

/** Quick cash buttons: exact amount, then the next round notes. */
export function quickCashAmounts(total: number): number[] {
  if (total <= 0) return [];
  const steps = [5, 10, 50, 100, 200, 500];
  const set = new Set<number>([round2(total)]);
  for (const s of steps) {
    const v = Math.ceil(total / s) * s;
    if (v > total) set.add(v);
    if (set.size >= 4) break;
  }
  return [...set].sort((a, b) => a - b);
}

export type AddResult =
  | { lines: CartLine[]; ok: true }
  | { lines: CartLine[]; ok: false; reason: "out" | "limit" | "inactive" };

/** Adds one unit (or `qty`) of a product. When `allowBackorder` is true, out-of-stock items can be added and resolved at checkout. */
export function addToCart(
  lines: CartLine[],
  product: SellableProduct,
  qty = 1,
  options?: { allowBackorder?: boolean },
): AddResult {
  if (!product.is_active) return { lines, ok: false, reason: "inactive" };
  const allowBackorder = options?.allowBackorder ?? false;
  if (!allowBackorder && product.stock <= 0) return { lines, ok: false, reason: "out" };
  const existing = lines.find((l) => l.productId === product.id);
  const next = round3((existing?.quantity ?? 0) + qty);
  if (!allowBackorder && next > product.stock) return { lines, ok: false, reason: "limit" };
  if (existing) {
    return {
      ok: true,
      lines: lines.map((l) =>
        l.productId === product.id
          ? {
              ...l,
              quantity: next,
              price: product.price,
              originalPrice: product.originalPrice,
              stock: product.stock,
            }
          : l,
      ),
    };
  }
  return {
    ok: true,
    lines: [
      ...lines,
      {
        productId: product.id,
        name: product.name,
        unit: product.unit,
        price: product.price,
        originalPrice: product.originalPrice,
        quantity: qty,
        stock: product.stock,
      },
    ],
  };
}

/** Sets a line's quantity; 0 or less removes it; capped at stock unless `allowBackorder` or custom/service item. */
export function setLineQuantity(
  lines: CartLine[],
  productId: string,
  quantity: number,
  options?: { allowBackorder?: boolean },
): CartLine[] {
  if (!Number.isFinite(quantity) || quantity <= 0)
    return lines.filter((l) => l.productId !== productId);
  const allowBackorder = options?.allowBackorder ?? false;
  return lines.map((l) => {
    if (l.productId !== productId) return l;
    const maxQty =
      allowBackorder || l.productId.startsWith("custom-") || l.productId.startsWith("service-")
        ? 99999
        : l.stock;
    return { ...l, quantity: round3(Math.min(quantity, maxQty)) };
  });
}

/** Refreshes a saved cart against current products: new prices/stock, drops missing or unsellable items unless `allowBackorder` is true. */
export function reconcileCart(
  lines: CartLine[],
  products: SellableProduct[],
  options?: { allowBackorder?: boolean },
): CartLine[] {
  const allowBackorder = options?.allowBackorder ?? false;
  const byId = new Map(products.map((p) => [p.id, p]));
  const out: CartLine[] = [];
  for (const l of lines) {
    if (l.productId.startsWith("custom-") || l.productId.startsWith("service-")) {
      out.push(l);
      continue;
    }
    const p = byId.get(l.productId);
    if (!p || !p.is_active) continue;
    if (!allowBackorder && p.stock <= 0) continue;
    out.push({
      ...l,
      name: p.name,
      unit: p.unit,
      price: l.batchId ? l.price : p.price,
      originalPrice: l.batchId ? l.originalPrice : p.originalPrice,
      stock: p.stock,
      quantity: allowBackorder ? l.quantity : Math.min(l.quantity, p.stock),
    });
  }
  return out;
}

export function findByBarcode<T extends SellableProduct>(
  products: T[],
  code: string,
): T | undefined {
  const c = code.trim();
  if (!c) return undefined;
  return products.find((p) => p.barcode === c);
}

export function searchProducts<T extends SellableProduct>(products: T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  const active = products.filter((p) => p.is_active);
  if (!q) return active;
  return active.filter((p) => p.name.toLowerCase().includes(q) || (p.barcode ?? "").startsWith(q));
}

/** Cash that should be in the drawer: opening + cash sales − cash refunds + cash collected from customers. */
export function expectedDrawerCash(
  openingCash: number,
  cashSalesTotal: number,
  cashRefunds = 0,
  cashCollections = 0,
): number {
  return round2(openingCash + cashSalesTotal - cashRefunds + cashCollections);
}

/** Reads the lines saved with a held invoice, skipping anything malformed. */
export function parseHeldItems(raw: unknown): CartLine[] {
  if (!Array.isArray(raw)) return [];
  const out: CartLine[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const productId = typeof r["productId"] === "string" ? r["productId"] : null;
    const quantity = Number(r["quantity"]);
    if (!productId || !Number.isFinite(quantity) || quantity <= 0) continue;
    out.push({
      productId,
      name: typeof r["name"] === "string" ? r["name"] : "",
      unit: typeof r["unit"] === "string" ? r["unit"] : "",
      price: Number(r["price"]) || 0,
      quantity,
      stock: Number(r["stock"]) || 0,
    });
  }
  return out;
}

/**
 * Brings a held invoice back into the cart at today's prices and stock.
 * `changed` is true when an item was dropped, its quantity cut, or its price moved since it was held.
 */
export function resumeHeldCart(
  saved: CartLine[],
  products: SellableProduct[],
  options?: { allowBackorder?: boolean },
): { lines: CartLine[]; changed: boolean } {
  const lines = reconcileCart(saved, products, options);
  const before = new Map(saved.map((l) => [l.productId, l]));
  const changed =
    lines.length !== saved.length ||
    lines.some((l) => {
      const b = before.get(l.productId);
      return !b || b.quantity !== l.quantity || b.price !== l.price;
    });
  return { lines, changed };
}

/** Merges a batch-allocated product into cart lines, splitting into separate lines when prices differ. */
export function applyBatchAllocationsToCart(
  lines: CartLine[],
  product: SellableProduct,
  allocations: {
    batchId: string | null;
    batchLabel?: string;
    quantity: number;
    sellPrice: number;
    costPrice: number;
  }[],
): CartLine[] {
  const withoutProduct = lines.filter((l) => l.productId !== product.id);
  const grouped: CartLine[] = [];
  for (const a of allocations) {
    const qty = round3(a.quantity);
    if (qty <= 0) continue;
    const price = round2(a.sellPrice);
    const cost = round2(a.costPrice);
    const sameAllocationIdx = grouped.findIndex(
      (g) =>
        Math.abs(g.price - price) < 0.001 &&
        Math.abs(round2(g.cost ?? 0) - cost) < 0.001 &&
        (g.batchId ?? null) === a.batchId,
    );
    if (sameAllocationIdx >= 0) {
      const prev = grouped[sameAllocationIdx]!;
      grouped[sameAllocationIdx] = {
        ...prev,
        quantity: round3(prev.quantity + qty),
      };
    } else {
      grouped.push({
        productId: product.id,
        name: product.name,
        unit: product.unit,
        price,
        originalPrice: a.batchId ? undefined : product.originalPrice,
        cost,
        batchId: a.batchId,
        batchLabel: a.batchLabel,
        quantity: qty,
        stock: product.stock,
      });
    }
  }
  // Keep original position when updating existing product in cart
  const firstIdx = lines.findIndex((l) => l.productId === product.id);
  if (firstIdx < 0) return [...withoutProduct, ...grouped];
  const before = lines.slice(0, firstIdx).filter((l) => l.productId !== product.id);
  const after = lines.slice(firstIdx).filter((l) => l.productId !== product.id);
  return [...before, ...grouped, ...after];
}
