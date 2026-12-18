import { addStockBatch, restoreBatchQuantity } from "@/lib/stock-batches";
import { syncSnapshotToDesktopDisk } from "@/lib/desktop-bridge";
import { addDamagedGood, isDefectReason } from "@/lib/damaged-goods";
import type { Category, Movement, Product } from "./catalog";
import type { Customer, ShiftSale } from "./pos-data";
import {
  asReceivedPaymentMethod,
  round2,
  round3,
  type PaymentMethod,
  type ReceivedPaymentMethod,
} from "./pos";
import { returnLineRefund } from "./sales";
import type { InvoiceDetails, ReturnResult, ReturnRow } from "./sales-data";

export const MOCK_CATEGORIES: Category[] = [
  { id: "cat-1", name: "ألبان وأجبان" },
  { id: "cat-2", name: "بقالة جافة" },
  { id: "cat-3", name: "زيوت وسمن" },
  { id: "cat-4", name: "مشروبات ومياه" },
  { id: "cat-5", name: "منظفات وعناية" },
];

export const MOCK_PRODUCTS: Product[] = [
  {
    id: "prod-1",
    name: "حليب جهينة كامل الدسم 1 لتر",
    barcode: "62230001001",
    category_id: "cat-1",
    price: 42.0,
    cost: 36.0,
    unit: "علبة",
    min_stock: 10,
    stock: 45,
    is_active: true,
  },
  {
    id: "prod-2",
    name: "جبنة دومتي بلس 500 جم",
    barcode: "62230001002",
    category_id: "cat-1",
    price: 38.0,
    cost: 31.0,
    unit: "علبة",
    min_stock: 8,
    stock: 28,
    is_active: true,
  },
  {
    id: "prod-3",
    name: "شاي العروسة 250 جم",
    barcode: "62230001003",
    category_id: "cat-2",
    price: 55.0,
    cost: 48.0,
    unit: "باكت",
    min_stock: 15,
    stock: 60,
    is_active: true,
  },
  {
    id: "prod-4",
    name: "سكر الأسرة فاخر 1 كجم",
    barcode: "62230001004",
    category_id: "cat-2",
    price: 35.0,
    cost: 30.0,
    unit: "كيس",
    min_stock: 20,
    stock: 85,
    is_active: true,
  },
  {
    id: "prod-5",
    name: "زيت عافية ذرة نقي 800 مل",
    barcode: "62230001005",
    category_id: "cat-3",
    price: 95.0,
    cost: 82.0,
    unit: "زجاجة",
    min_stock: 10,
    stock: 22,
    is_active: true,
  },
  {
    id: "prod-6",
    name: "مكرونة الملكة فرن 400 جم",
    barcode: "62230001006",
    category_id: "cat-2",
    price: 15.0,
    cost: 11.5,
    unit: "كيس",
    min_stock: 25,
    stock: 110,
    is_active: true,
  },
  {
    id: "prod-7",
    name: "أرز مصري المطبخ 1 كجم",
    barcode: "62230001007",
    category_id: "cat-2",
    price: 32.0,
    cost: 26.0,
    unit: "كيس",
    min_stock: 15,
    stock: 45,
    is_active: true,
  },
  {
    id: "prod-8",
    name: "كوكاكولا كانز 330 مل",
    barcode: "62230001008",
    category_id: "cat-4",
    price: 15.0,
    cost: 11.0,
    unit: "كانز",
    min_stock: 24,
    stock: 72,
    is_active: true,
  },
  {
    id: "prod-9",
    name: "مياه معدنية نستله 1.5 لتر",
    barcode: "62230001009",
    category_id: "cat-4",
    price: 10.0,
    cost: 7.0,
    unit: "زجاجة",
    min_stock: 30,
    stock: 96,
    is_active: true,
  },
  {
    id: "prod-10",
    name: "مسحوق غسيل أريال أوتوماتيك 1 كجم",
    barcode: "62230001010",
    category_id: "cat-5",
    price: 85.0,
    cost: 70.0,
    unit: "كيس",
    min_stock: 5,
    stock: 14,
    is_active: true,
  },
];

export const MOCK_CUSTOMERS: Customer[] = [
  { id: "cust-1", name: "عميل نقدي (عام)", phone: null },
  { id: "cust-2", name: "د. محمود العزازي", phone: "01012345678" },
  { id: "cust-3", name: "شركة الأمل للمقاولات", phone: "01234567890" },
  { id: "cust-4", name: "أ. هاني عبد الله", phone: "01198765432" },
];

export interface MockSupplier {
  id: string;
  name: string;
  company: string;
  phone: string | null;
  notes: string;
  is_active: boolean;
  purchases_count: number;
  purchases_total: number;
  paid_total: number;
  balance: number;
  last_purchase_at: string | null;
}

export const MOCK_SUPPLIERS: MockSupplier[] = [
  {
    id: "sup-1",
    name: "الحاج صبحي رضوان",
    company: "شركة الدلتا لتجارة الجملة",
    phone: "01099887766",
    notes: "مورد البقالة والزيوت الرئيسي",
    is_active: true,
    purchases_count: 14,
    purchases_total: 48500,
    paid_total: 45000,
    balance: 3500,
    last_purchase_at: null,
  },
  {
    id: "sup-2",
    name: "م. طارق عبد الرحمن",
    company: "مؤسسة النيل للتوريدات الغذائية",
    phone: "01288776655",
    notes: "مورد الألبان والأجبان",
    is_active: true,
    purchases_count: 8,
    purchases_total: 24000,
    paid_total: 24000,
    balance: 0,
    last_purchase_at: null,
  },
];

function safeWriteStorage(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(key, value);
    void syncSnapshotToDesktopDisk();
  } catch (err) {
    console.warn("Storage write failed:", key, err);
  }
}

const STORAGE_PRODUCTS_KEY = "liv:mock-products";
const STORAGE_CATEGORIES_KEY = "liv:mock-categories";
const STORAGE_CUSTOMERS_KEY = "liv:mock-customers";
const STORAGE_SUPPLIERS_KEY = "liv:mock-suppliers";
const STORAGE_SALES_KEY = "liv:mock-sales";

export function getMockProducts(): Product[] {
  if (typeof window === "undefined") return MOCK_PRODUCTS;
  const stored = localStorage.getItem(STORAGE_PRODUCTS_KEY);
  if (!stored) {
    safeWriteStorage(STORAGE_PRODUCTS_KEY, JSON.stringify(MOCK_PRODUCTS));
    return MOCK_PRODUCTS;
  }
  try {
    return JSON.parse(stored);
  } catch {
    return MOCK_PRODUCTS;
  }
}

export function saveMockProducts(products: Product[]) {
  if (typeof window === "undefined") return;
  safeWriteStorage(STORAGE_PRODUCTS_KEY, JSON.stringify(products));
}

export function getMockCategories(): Category[] {
  if (typeof window === "undefined") return MOCK_CATEGORIES;
  const stored = localStorage.getItem(STORAGE_CATEGORIES_KEY);
  if (!stored) {
    safeWriteStorage(STORAGE_CATEGORIES_KEY, JSON.stringify(MOCK_CATEGORIES));
    return MOCK_CATEGORIES;
  }
  try {
    return JSON.parse(stored);
  } catch {
    return MOCK_CATEGORIES;
  }
}

export function getMockCustomers(): Customer[] {
  if (typeof window === "undefined") return MOCK_CUSTOMERS;
  const stored = localStorage.getItem(STORAGE_CUSTOMERS_KEY);
  if (!stored) {
    safeWriteStorage(STORAGE_CUSTOMERS_KEY, JSON.stringify(MOCK_CUSTOMERS));
    return MOCK_CUSTOMERS;
  }
  try {
    return JSON.parse(stored);
  } catch {
    return MOCK_CUSTOMERS;
  }
}

export function addMockCustomer(customer: Customer) {
  const list = getMockCustomers();
  const updated = [customer, ...list];
  if (typeof window !== "undefined") {
    safeWriteStorage(STORAGE_CUSTOMERS_KEY, JSON.stringify(updated));
  }
  return updated;
}

export function getMockSuppliers(): MockSupplier[] {
  if (typeof window === "undefined") return MOCK_SUPPLIERS;
  const stored = localStorage.getItem(STORAGE_SUPPLIERS_KEY);
  if (!stored) {
    safeWriteStorage(STORAGE_SUPPLIERS_KEY, JSON.stringify(MOCK_SUPPLIERS));
    return MOCK_SUPPLIERS;
  }
  try {
    return JSON.parse(stored);
  } catch {
    return MOCK_SUPPLIERS;
  }
}

export function addMockSupplier(supplier: MockSupplier) {
  const list = getMockSuppliers();
  const updated = [supplier, ...list];
  if (typeof window !== "undefined") {
    safeWriteStorage(STORAGE_SUPPLIERS_KEY, JSON.stringify(updated));
  }
  return updated;
}

export function getMockShiftSales(shiftId: string): ShiftSale[] {
  if (typeof window === "undefined") return [];
  const stored = localStorage.getItem(`${STORAGE_SALES_KEY}:${shiftId}`);
  if (!stored) return [];
  try {
    return JSON.parse(stored);
  } catch {
    return [];
  }
}

export function addMockShiftSale(shiftId: string, sale: ShiftSale) {
  const current = getMockShiftSales(shiftId);
  const updated = [sale, ...current];
  if (typeof window !== "undefined") {
    safeWriteStorage(`${STORAGE_SALES_KEY}:${shiftId}`, JSON.stringify(updated));
  }
  return updated;
}

export function getAllMockSales(): ShiftSale[] {
  if (typeof window === "undefined") return [];
  const all: ShiftSale[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(STORAGE_SALES_KEY)) {
      try {
        const items = JSON.parse(localStorage.getItem(key) || "[]");
        if (Array.isArray(items)) all.push(...items);
      } catch {
        // ignore malformed shift sales JSON
      }
    }
  }
  return all;
}

export function addMockProduct(input: {
  name: string;
  barcode: string | null;
  category_id: string | null;
  price: number;
  cost: number;
  unit: string;
  min_stock: number;
  stock: number;
}): Product {
  const current = getMockProducts();
  const newProduct: Product = {
    id: "prod-" + Date.now(),
    name: input.name,
    barcode: input.barcode,
    category_id: input.category_id,
    price: input.price,
    cost: input.cost,
    unit: input.unit,
    min_stock: input.min_stock,
    stock: input.stock,
    is_active: true,
  };
  const updated = [newProduct, ...current];
  saveMockProducts(updated);
  return newProduct;
}

export function updateMockProduct(id: string, updates: Partial<Product>): Product | null {
  const current = getMockProducts();
  const index = current.findIndex((p) => p.id === id);
  const existing = index !== -1 ? current[index] : undefined;
  if (!existing) return null;
  const updatedItem: Product = { ...existing, ...updates };
  current[index] = updatedItem;
  saveMockProducts([...current]);
  return updatedItem;
}

export function deleteMockProduct(id: string): void {
  const current = getMockProducts();
  saveMockProducts(current.filter((p) => p.id !== id));
}

export function addMockCategory(name: string): Category {
  const current = getMockCategories();
  const newCat: Category = {
    id: "cat-" + Date.now(),
    name: name.trim(),
  };
  const updated = [...current, newCat];
  if (typeof window !== "undefined") {
    safeWriteStorage(STORAGE_CATEGORIES_KEY, JSON.stringify(updated));
  }
  return newCat;
}

export function deleteMockCategory(id: string): void {
  const remaining = getMockCategories().filter((c) => c.id !== id);
  if (typeof window !== "undefined") {
    safeWriteStorage(STORAGE_CATEGORIES_KEY, JSON.stringify(remaining));
  }
  const prods = getMockProducts();
  let changed = false;
  const nextProds = prods.map((p) => {
    if (p.category_id === id) {
      changed = true;
      return { ...p, category_id: null };
    }
    return p;
  });
  if (changed) saveMockProducts(nextProds);
  // Ensure deletion persists to desktop disk immediately
  if (typeof window !== "undefined") {
    try {
      window.dispatchEvent(new CustomEvent("liv:categories-updated"));
    } catch {
      // ignore
    }
  }
}

export function adjustMockStock(productId: string, delta: number) {
  const current = getMockProducts();
  const p = current.find((x) => x.id === productId);
  if (p) {
    p.stock = Math.max(0, Math.round((p.stock + delta) * 1000) / 1000);
    saveMockProducts([...current]);
    // Keep display/warehouse stock split map synchronized with actual total stock
    if (typeof window !== "undefined" && delta !== 0) {
      try {
        const key = "liv:stock-locations-v1";
        const raw = localStorage.getItem(key);
        if (raw) {
          const map = JSON.parse(raw) as Record<
            string,
            { displayStock: number; warehouseStock: number }
          >;
          const saved = map[productId];
          if (saved) {
            let d = Math.max(0, Math.round((Number(saved.displayStock) || 0) * 1000) / 1000);
            let w = Math.max(0, Math.round((Number(saved.warehouseStock) || 0) * 1000) / 1000);
            if (delta > 0) {
              d = Math.round((d + delta) * 1000) / 1000;
            } else {
              let toDeduct = Math.abs(delta);
              const fromD = Math.min(d, toDeduct);
              d = Math.round((d - fromD) * 1000) / 1000;
              toDeduct = Math.round((toDeduct - fromD) * 1000) / 1000;
              w = Math.max(0, Math.round((w - toDeduct) * 1000) / 1000);
            }
            map[productId] = { displayStock: d, warehouseStock: w };
            safeWriteStorage(key, JSON.stringify(map));
            window.dispatchEvent(new CustomEvent("liv:stock-locations-updated"));
          }
        }
      } catch {
        // ignore split sync errors
      }
    }
  }
}

/* ---------------------------------------------------------------- Mock Held Sales */

const STORAGE_HELD_SALES_KEY = "liv:mock-held-sales";

export interface MockHeldSale {
  id: string;
  hold_no: number;
  held_by_name: string;
  note: string;
  items: unknown[];
  discount_mode: "percent" | "amount" | null;
  discount_value: number;
  subtotal: number;
  created_at: string;
}

export function getMockHeldSales(): MockHeldSale[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_HELD_SALES_KEY);
    if (!raw) return [];
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export function saveMockHeldSales(sales: MockHeldSale[]): void {
  if (typeof window === "undefined") return;
  safeWriteStorage(STORAGE_HELD_SALES_KEY, JSON.stringify(sales));
}

export function addMockHeldSale(
  sale: Omit<MockHeldSale, "id" | "hold_no" | "created_at">,
): MockHeldSale {
  const current = getMockHeldSales();
  const nextHoldNo = current.length > 0 ? Math.max(...current.map((s) => s.hold_no)) + 1 : 1;
  const newSale: MockHeldSale = {
    ...sale,
    id: "held-" + Date.now(),
    hold_no: nextHoldNo,
    created_at: new Date().toISOString(),
  };
  saveMockHeldSales([newSale, ...current]);
  return newSale;
}

export function deleteMockHeldSale(id: string): MockHeldSale | null {
  const current = getMockHeldSales();
  const target = current.find((s) => s.id === id);
  if (!target) return null;
  saveMockHeldSales(current.filter((s) => s.id !== id));
  return target;
}

/* ---------------------------------------------------------------- Mock Inventory Movements */

const STORAGE_MOVEMENTS_KEY = "liv:mock-movements";

export function getMockMovements(): Movement[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_MOVEMENTS_KEY);
    if (!raw) return [];
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export function saveMockMovements(moves: Movement[]): void {
  if (typeof window === "undefined") return;
  safeWriteStorage(STORAGE_MOVEMENTS_KEY, JSON.stringify(moves));
}

export function addMockMovement(input: {
  product_id: string;
  movement_type: "in" | "out" | "adjust";
  quantity: number;
  reason: string;
}): Movement {
  const current = getMockMovements();
  const newMove: Movement = {
    id: "mov-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
    product_id: input.product_id,
    movement_type: input.movement_type,
    quantity: input.quantity,
    reason: input.reason,
    created_at: new Date().toISOString(),
  };
  saveMockMovements([newMove, ...current]);
  return newMove;
}

/* ---------------------------------------------------------------- Mock Sales Snapshot / Reset */

export function getAllMockSalesRecordMap(): Record<string, ShiftSale[]> {
  if (typeof window === "undefined") return {};
  const map: Record<string, ShiftSale[]> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(STORAGE_SALES_KEY)) {
      try {
        const items = JSON.parse(localStorage.getItem(key) || "[]");
        if (Array.isArray(items)) map[key] = items;
      } catch {
        // ignore
      }
    }
  }
  return map;
}

export function resetAllMockSales(): void {
  if (typeof window === "undefined") return;
  const keysToRemove: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(STORAGE_SALES_KEY)) {
      keysToRemove.push(key);
    }
  }
  for (const k of keysToRemove) {
    localStorage.removeItem(k);
  }
}

export function restoreMockSalesRecordMap(map: Record<string, ShiftSale[]>): void {
  if (typeof window === "undefined") return;
  resetAllMockSales();
  for (const [key, items] of Object.entries(map)) {
    safeWriteStorage(key, JSON.stringify(items));
  }
}

/* ---------------------------------------------------------------- Mock Full Invoices & Returns */

const STORAGE_MOCK_INVOICES_KEY = "liv:mock-invoices";
const STORAGE_MOCK_RETURNS_KEY = "liv:mock-returns";

export function getMockInvoices(): InvoiceDetails[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_MOCK_INVOICES_KEY);
    if (!raw) return [];
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export function saveMockInvoices(list: InvoiceDetails[]): void {
  if (typeof window === "undefined") return;
  safeWriteStorage(STORAGE_MOCK_INVOICES_KEY, JSON.stringify(list));
}

export function addMockInvoice(details: InvoiceDetails): void {
  const current = getMockInvoices();
  saveMockInvoices([details, ...current]);
}

export function getMockInvoiceByNo(invoiceNo: number): InvoiceDetails | null {
  const found = getMockInvoices().find((d) => d.sale.invoice_no === invoiceNo);
  if (found) return found;

  // Fallback for older basic mock sales without line details
  const basic = getAllMockSales().find((s) => s.invoice_no === invoiceNo);
  if (!basic) return null;
  return {
    sale: {
      id: basic.id,
      invoice_no: basic.invoice_no,
      created_at: basic.created_at,
      payment_method: basic.payment_method,
      subtotal: Number(basic.total),
      discount: 0,
      total: Number(basic.total),
      paid_amount: Number(basic.total),
      change_amount: 0,
      cashier_name: "الكاشير",
      cashier_id: basic.cashier_id,
      customer_id: null,
      customer_name: null,
      customer_phone: null,
    },
    items: [],
    returns: [],
    refunded: 0,
  };
}

export function getMockReturns(): ReturnRow[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_MOCK_RETURNS_KEY);
    if (!raw) return [];
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export function saveMockReturns(list: ReturnRow[]): void {
  if (typeof window === "undefined") return;
  safeWriteStorage(STORAGE_MOCK_RETURNS_KEY, JSON.stringify(list));
}

export function addMockReturn(
  saleId: string,
  itemsToReturn: { sale_item_id: string; quantity: number }[],
  reason: string,
  cashierName: string,
): ReturnResult {
  const invoices = getMockInvoices();
  const invIdx = invoices.findIndex((d) => d.sale.id === saleId);
  const inv = invIdx !== -1 ? invoices[invIdx] : undefined;
  if (!inv) {
    throw new Error("تعذر العثور على الفاتورة المطلوبة للمرتجع");
  }
  if (!Array.isArray(itemsToReturn) || itemsToReturn.length === 0) {
    throw new Error("اختر صنفاً واحداً على الأقل للمرتجع");
  }

  // Validate and merge duplicate requests before changing stock or writing records.
  const requestedByItem = new Map<string, number>();
  for (const request of itemsToReturn) {
    if (
      !request ||
      typeof request.sale_item_id !== "string" ||
      !request.sale_item_id.trim() ||
      !Number.isFinite(request.quantity) ||
      request.quantity <= 0
    ) {
      throw new Error("بيانات المرتجع غير صالحة؛ تحقق من الصنف والكمية.");
    }
    const quantity = round3(request.quantity);
    const merged = round3((requestedByItem.get(request.sale_item_id) ?? 0) + quantity);
    requestedByItem.set(request.sale_item_id, merged);
  }

  const itemById = new Map(inv.items.map((item) => [item.id, item]));
  for (const [saleItemId, quantity] of requestedByItem) {
    const item = itemById.get(saleItemId);
    if (!item) {
      throw new Error("أحد الأصناف المطلوبة لا ينتمي إلى الفاتورة المحددة.");
    }
    const remaining = round3(
      Math.max(0, Number(item.quantity) - Number(item.returned_quantity ?? 0)),
    );
    if (quantity > remaining + 0.0001) {
      throw new Error(`الكمية المرتجعة من "${item.product_name}" أكبر من المتبقي في الفاتورة.`);
    }
  }

  const currentReturns = getMockReturns();
  const nextReturnNo =
    currentReturns.length > 0 ? Math.max(...currentReturns.map((r) => r.return_no)) + 1 : 101;
  const returnLines: {
    sale_item_id: string;
    product_name: string;
    quantity: number;
    refund_amount: number;
  }[] = [];
  let totalRefund = 0;

  for (const [saleItemId, quantity] of requestedByItem) {
    const item = itemById.get(saleItemId)!;
    const lineRefund = returnLineRefund(
      item.unit_price,
      quantity,
      inv.sale.subtotal,
      inv.sale.total,
    );
    totalRefund = round2(totalRefund + lineRefund);
    returnLines.push({
      sale_item_id: item.id,
      product_name: item.product_name,
      quantity,
      refund_amount: lineRefund,
    });
  }

  const maximumRefund = round2(Math.max(0, inv.sale.total - Number(inv.refunded ?? 0)));
  if (totalRefund <= 0 || totalRefund > maximumRefund + 0.01) {
    throw new Error("قيمة المرتجع تتجاوز الرصيد غير المسترد من الفاتورة.");
  }
  if (totalRefund > maximumRefund) {
    const lastLine = returnLines[returnLines.length - 1];
    if (lastLine) {
      lastLine.refund_amount = round2(lastLine.refund_amount - (totalRefund - maximumRefund));
      totalRefund = maximumRefund;
    }
  }

  // Only after every line and refund amount passes validation do we apply stock effects.
  const updatedItems = inv.items.map((item) => {
    const quantity = requestedByItem.get(item.id);
    if (quantity === undefined) return item;

    if (
      item.product_id &&
      !item.product_id.startsWith("custom-") &&
      !item.product_id.startsWith("service-")
    ) {
      if (isDefectReason(reason)) {
        const prod = getMockProducts().find((p) => p.id === item.product_id);
        addDamagedGood({
          productId: item.product_id,
          productName: item.product_name,
          quantity,
          unitCost: item.unit_cost !== undefined ? Number(item.unit_cost) : (prod?.cost ?? 0),
          unitPrice: item.unit_price,
          source: "return_defect",
          reason: reason.trim() || "عيب تصنيع",
          invoiceNo: inv.sale.invoice_no,
        });
        addMockMovement({
          product_id: item.product_id,
          movement_type: "out",
          quantity,
          reason: `هالك / عيب تصنيع (مرتجع فاتورة #${inv.sale.invoice_no} — لا يُعاد للمخزون)`,
        });
      } else {
        adjustMockStock(item.product_id, quantity);
        restoreBatchQuantity(item.product_id, quantity, item.batch_id);
        addMockMovement({
          product_id: item.product_id,
          movement_type: "in",
          quantity,
          reason: `مرتجع فاتورة #${inv.sale.invoice_no}${reason ? ` — ${reason}` : ""}`,
        });
      }
    }

    return {
      ...item,
      returned_quantity: round3(Number(item.returned_quantity ?? 0) + quantity),
    };
  });

  const returnId = "mock-ret-" + Date.now();
  const nowIso = new Date().toISOString();
  const refundMethod = inv.sale.payment_method;

  const updatedInvoice: InvoiceDetails = {
    ...inv,
    items: updatedItems,
    refunded: round2(Number(inv.refunded ?? 0) + totalRefund),
    returns: [
      {
        id: returnId,
        return_no: nextReturnNo,
        created_at: nowIso,
        total: totalRefund,
        refund_method: refundMethod,
        reason,
        cashier_name: cashierName,
        items: returnLines,
      },
      ...inv.returns,
    ],
  };

  invoices[invIdx] = updatedInvoice;
  saveMockInvoices(invoices);

  const newReturnRow: ReturnRow = {
    id: returnId,
    return_no: nextReturnNo,
    invoice_no: inv.sale.invoice_no,
    created_at: nowIso,
    total: totalRefund,
    refund_method: refundMethod,
    reason,
    cashier_name: cashierName,
  };
  saveMockReturns([newReturnRow, ...currentReturns]);

  return {
    return_id: returnId,
    return_no: nextReturnNo,
    invoice_no: inv.sale.invoice_no,
    total: totalRefund,
    refund_method: refundMethod,
  };
}

/* ---------------------------------------------------------------- Mock Expenses & Cash Drawer Moves */

export type ExpenseCategory =
  "rent" | "utilities" | "salaries" | "maintenance" | "supplies" | "other";

export interface ExpenseRecord {
  id: string;
  title: string;
  category: ExpenseCategory;
  amount: number;
  kind: "expense" | "deposit"; // expense = outflow, deposit = inflow to cash box
  method: "cash" | "card" | "wallet";
  note: string;
  created_by: string;
  created_at: string;
}

const STORAGE_EXPENSES_KEY = "liv:mock-expenses";

export function getMockExpenses(): ExpenseRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_EXPENSES_KEY);
    if (!raw) return [];
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export function saveMockExpenses(list: ExpenseRecord[]): void {
  if (typeof window === "undefined") return;
  safeWriteStorage(STORAGE_EXPENSES_KEY, JSON.stringify(list));
}

export function addMockExpense(input: Omit<ExpenseRecord, "id" | "created_at">): ExpenseRecord {
  const current = getMockExpenses();
  const item: ExpenseRecord = {
    ...input,
    id: "exp-" + Date.now(),
    created_at: new Date().toISOString(),
  };
  saveMockExpenses([item, ...current]);
  return item;
}

export function deleteMockExpense(id: string): void {
  saveMockExpenses(getMockExpenses().filter((e) => e.id !== id));
}

/* ---------------------------------------------------------------- Mock Customer & Supplier Ledgers */

const STORAGE_CUST_PAYMENTS_KEY = "liv:mock-customer-payments";
const STORAGE_SUPP_PURCHASES_KEY = "liv:mock-supplier-purchases";
const STORAGE_SUPP_PAYMENTS_KEY = "liv:mock-supplier-payments";

export interface MockCustPayment {
  id: string;
  customer_id: string;
  payment_no: number;
  amount: number;
  method: ReceivedPaymentMethod;
  note: string;
  created_at: string;
}

export function getMockCustomerPayments(): MockCustPayment[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(STORAGE_CUST_PAYMENTS_KEY) || "[]");
  } catch {
    return [];
  }
}

export function addMockCustomerPayment(
  customerId: string,
  amount: number,
  method: ReceivedPaymentMethod,
  note: string,
) {
  const all = getMockCustomerPayments();
  const nextNo = all.length > 0 ? Math.max(...all.map((p) => p.payment_no)) + 1 : 501;
  const entry: MockCustPayment = {
    id: "cpay-" + Date.now(),
    customer_id: customerId,
    payment_no: nextNo,
    amount,
    method,
    note,
    created_at: new Date().toISOString(),
  };
  safeWriteStorage(STORAGE_CUST_PAYMENTS_KEY, JSON.stringify([entry, ...all]));
  return { payment_no: nextNo, balance: 0 };
}

export function upsertMockCustomer(
  id: string | null,
  input: { name: string; phone: string | null },
): { id: string } {
  const list = getMockCustomers();
  if (id) {
    const updated = list.map((c) =>
      c.id === id ? { ...c, name: input.name, phone: input.phone } : c,
    );
    safeWriteStorage(STORAGE_CUSTOMERS_KEY, JSON.stringify(updated));
    return { id };
  }
  const newId = "cust-" + Date.now();
  addMockCustomer({ id: newId, name: input.name, phone: input.phone });
  return { id: newId };
}

export function upsertMockSupplier(
  id: string | null,
  input: { name: string; company: string; phone: string | null; notes: string; is_active: boolean },
) {
  const list = getMockSuppliers();
  if (id) {
    const updated = list.map((s) => (s.id === id ? { ...s, ...input } : s));
    safeWriteStorage(STORAGE_SUPPLIERS_KEY, JSON.stringify(updated));
  } else {
    addMockSupplier({
      id: "supp-" + Date.now(),
      name: input.name,
      company: input.company,
      phone: input.phone,
      notes: input.notes,
      is_active: input.is_active,
      purchases_count: 0,
      purchases_total: 0,
      paid_total: 0,
      balance: 0,
      last_purchase_at: null,
    });
  }
}

export interface MockPurchaseRecord {
  id: string;
  supplier_id: string;
  purchase_no: number;
  supplier_ref: string;
  invoice_date: string;
  total: number;
  paid: number;
  notes: string;
  items: {
    product_name: string;
    unit: string;
    quantity: number;
    unit_cost: number;
    line_total: number;
  }[];
}

export interface MockSupplierPayRecord {
  id: string;
  supplier_id: string;
  payment_no: number;
  created_at: string;
  method: ReceivedPaymentMethod;
  amount: number;
  note: string;
}

export function getMockSupplierPurchases(supplierId?: string): MockPurchaseRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const all: MockPurchaseRecord[] = JSON.parse(
      localStorage.getItem(STORAGE_SUPP_PURCHASES_KEY) || "[]",
    );
    return supplierId ? all.filter((p) => p.supplier_id === supplierId) : all;
  } catch {
    return [];
  }
}

export function getMockSupplierPayments(supplierId?: string): MockSupplierPayRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const all: MockSupplierPayRecord[] = JSON.parse(
      localStorage.getItem(STORAGE_SUPP_PAYMENTS_KEY) || "[]",
    );
    return supplierId ? all.filter((p) => p.supplier_id === supplierId) : all;
  } catch {
    return [];
  }
}

export function createMockPurchase(input: {
  supplierId: string;
  items: { product_id: string; quantity: number; unit_cost: number }[];
  paid: number;
  method: PaymentMethod;
  supplierRef: string;
  invoiceDate: string;
  notes: string;
}) {
  const products = getMockProducts();
  const byId = new Map(products.map((p) => [p.id, p]));
  const allPurchases = getMockSupplierPurchases();
  const nextNo =
    allPurchases.length > 0 ? Math.max(...allPurchases.map((p) => p.purchase_no)) + 1 : 201;

  let total = 0;
  const resolvedItems = input.items.map((item) => {
    const prod = byId.get(item.product_id);
    const lineTotal = round2(item.quantity * item.unit_cost);
    total = round2(total + lineTotal);
    if (prod) {
      adjustMockStock(prod.id, item.quantity);

      // Supplier purchases enter the warehouse as a new cost-specific lot.
      // adjustMockStock adds the quantity to display stock, so move only this
      // purchased quantity into the warehouse split without changing the total.
      if (typeof window !== "undefined") {
        try {
          const splitKey = "liv:stock-locations-v1";
          const map = JSON.parse(localStorage.getItem(splitKey) || "{}") as Record<
            string,
            { displayStock: number; warehouseStock: number }
          >;
          const saved = map[prod.id];
          map[prod.id] = saved
            ? {
                displayStock: Math.max(0, round3(Number(saved.displayStock) - item.quantity)),
                warehouseStock: round3(Number(saved.warehouseStock) + item.quantity),
              }
            : {
                displayStock: round3(prod.stock),
                warehouseStock: round3(item.quantity),
              };
          localStorage.setItem(splitKey, JSON.stringify(map));
          void syncSnapshotToDesktopDisk();
          window.dispatchEvent(new CustomEvent("liv:stock-locations-updated"));
        } catch {
          // Keep the stock total even if the optional location snapshot cannot be updated.
        }
      }

      addStockBatch({
        productId: prod.id,
        quantity: item.quantity,
        sellPrice: prod.price,
        costPrice: item.unit_cost,
        label: `شراء #${nextNo}`,
      });

      addMockMovement({
        product_id: prod.id,
        movement_type: "in",
        quantity: item.quantity,
        reason: `فاتورة شراء #${nextNo}`,
      });
    }
    return {
      product_name: prod?.name ?? "صنف",
      unit: prod?.unit ?? "قطعة",
      quantity: item.quantity,
      unit_cost: item.unit_cost,
      line_total: lineTotal,
    };
  });

  const rec: MockPurchaseRecord = {
    id: "purch-" + Date.now(),
    supplier_id: input.supplierId,
    purchase_no: nextNo,
    supplier_ref: input.supplierRef,
    invoice_date: input.invoiceDate,
    total,
    paid: input.paid,
    notes: input.notes,
    items: resolvedItems,
  };
  safeWriteStorage(STORAGE_SUPP_PURCHASES_KEY, JSON.stringify([rec, ...allPurchases]));

  if (input.paid > 0) {
    recordMockSupplierPayment(
      input.supplierId,
      input.paid,
      asReceivedPaymentMethod(input.method),
      `دفعة فاتورة شراء #${nextNo}`,
    );
  }

  // Update supplier summary totals
  const suppliers = getMockSuppliers();
  const updatedSuppliers = suppliers.map((s) => {
    if (s.id !== input.supplierId) return s;
    const newPurchasesTotal = round2(s.purchases_total + total);
    // recordMockSupplierPayment already applied input.paid above.
    // Keep its updated paid_total instead of adding the same payment again.
    const paidTotal = round2(s.paid_total);
    return {
      ...s,
      purchases_count: s.purchases_count + 1,
      purchases_total: newPurchasesTotal,
      paid_total: paidTotal,
      balance: round2(newPurchasesTotal - paidTotal),
      last_purchase_at: new Date().toISOString(),
    };
  });
  safeWriteStorage(STORAGE_SUPPLIERS_KEY, JSON.stringify(updatedSuppliers));

  return { purchase_no: nextNo, total, remaining: round2(Math.max(0, total - input.paid)) };
}

export function recordMockSupplierPayment(
  supplierId: string,
  amount: number,
  method: ReceivedPaymentMethod,
  note: string,
) {
  const all = getMockSupplierPayments();
  const nextNo = all.length > 0 ? Math.max(...all.map((p) => p.payment_no)) + 1 : 301;
  const entry: MockSupplierPayRecord = {
    id: "spay-" + Date.now(),
    supplier_id: supplierId,
    payment_no: nextNo,
    created_at: new Date().toISOString(),
    method,
    amount,
    note,
  };
  safeWriteStorage(STORAGE_SUPP_PAYMENTS_KEY, JSON.stringify([entry, ...all]));

  const suppliers = getMockSuppliers();
  let newBalance = 0;
  const updated = suppliers.map((s) => {
    if (s.id !== supplierId) return s;
    const paid_total = round2(s.paid_total + amount);
    newBalance = round2(s.purchases_total - paid_total);
    return { ...s, paid_total, balance: newBalance };
  });
  safeWriteStorage(STORAGE_SUPPLIERS_KEY, JSON.stringify(updated));
  return { payment_no: nextNo, balance: newBalance };
}

/** Completely removes an invoice and all related records (shift sale, returns, movements)
 *  and restores the unreturned sold quantities back to product stock. */
export function deleteMockInvoiceCompletely(invoiceIdOrNo: string | number): {
  ok: boolean;
  invoiceNo?: number;
  restoredItems: number;
} {
  if (typeof window === "undefined") return { ok: false, restoredItems: 0 };
  const invoices = getMockInvoices();
  const target = invoices.find(
    (d) =>
      d.sale.id === invoiceIdOrNo ||
      (typeof invoiceIdOrNo === "number" && d.sale.invoice_no === invoiceIdOrNo),
  );
  const targetId = target?.sale.id ?? (typeof invoiceIdOrNo === "string" ? invoiceIdOrNo : "");
  const targetNo =
    target?.sale.invoice_no ?? (typeof invoiceIdOrNo === "number" ? invoiceIdOrNo : undefined);

  let restoredItems = 0;
  // 1. Restore net sold quantities to product stock
  if (target) {
    for (const item of target.items) {
      if (!item.product_id) continue;
      if (item.product_id.startsWith("custom-") || item.product_id.startsWith("service-")) continue;
      const netQty = Math.max(0, Number(item.quantity ?? 0) - Number(item.returned_quantity ?? 0));
      if (netQty > 0) {
        adjustMockStock(item.product_id, netQty);
        restoreBatchQuantity(item.product_id, netQty, item.batch_id);
        restoredItems++;
      }
    }
  }

  // 2. Remove from invoices list
  if (targetId || targetNo !== undefined) {
    const nextInvoices = invoices.filter(
      (d) => d.sale.id !== targetId && (targetNo === undefined || d.sale.invoice_no !== targetNo),
    );
    saveMockInvoices(nextInvoices);
  }

  // 3. Remove from shift sales map (all shifts)
  const salesMap = getAllMockSalesRecordMap();
  let salesChanged = false;
  for (const [shiftId, list] of Object.entries(salesMap)) {
    const filtered = list.filter(
      (s) => s.id !== targetId && (targetNo === undefined || s.invoice_no !== targetNo),
    );
    if (filtered.length !== list.length) {
      salesMap[shiftId] = filtered;
      salesChanged = true;
    }
  }
  if (salesChanged) {
    restoreMockSalesRecordMap(salesMap);
  }

  // 4. Remove related returns
  if (targetNo !== undefined) {
    const returns = getMockReturns();
    const nextReturns = returns.filter((r) => r.invoice_no !== targetNo);
    if (nextReturns.length !== returns.length) {
      saveMockReturns(nextReturns);
    }
  }

  // 5. Remove related inventory movements ("مبيعات فاتورة #X")
  if (targetNo !== undefined) {
    const moves = getMockMovements();
    const tag = `#${targetNo}`;
    const nextMoves = moves.filter(
      (m) => !(m.reason && m.reason.includes("فاتورة") && m.reason.includes(tag)),
    );
    if (nextMoves.length !== moves.length) {
      saveMockMovements(nextMoves);
    }
  }

  return { ok: Boolean(targetId || targetNo !== undefined), invoiceNo: targetNo, restoredItems };
}

/** Owner-only: clears ALL invoices, shift sales, returns, and invoice-related movements. */
export function resetAllMockInvoices(): { clearedInvoices: number } {
  if (typeof window === "undefined") return { clearedInvoices: 0 };
  const count = getMockInvoices().length;
  saveMockInvoices([]);
  resetAllMockSales();
  saveMockReturns([]);
  const moves = getMockMovements();
  const nextMoves = moves.filter((m) => !(m.reason && m.reason.includes("فاتورة")));
  if (nextMoves.length !== moves.length) {
    saveMockMovements(nextMoves);
  }
  // Also clear damaged goods records tied to deleted invoice returns
  try {
    const rawDmg = localStorage.getItem("liv:damaged-goods-v1");
    if (rawDmg) {
      const dmg = JSON.parse(rawDmg) as Array<{ source?: string }>;
      const keptDmg = Array.isArray(dmg) ? dmg.filter((d) => d.source !== "return_defect") : [];
      safeWriteStorage("liv:damaged-goods-v1", JSON.stringify(keptDmg));
      window.dispatchEvent(new CustomEvent("liv:damaged-goods-updated"));
    }
  } catch {
    // ignore damaged goods cleanup errors
  }
  return { clearedInvoices: count };
}
