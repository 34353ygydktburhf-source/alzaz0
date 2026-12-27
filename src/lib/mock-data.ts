import { deductBatchesAfterSale, restoreBatchQuantity } from "@/lib/stock-batches";
import { isDesktopApp, syncSnapshotToDesktopDisk } from "@/lib/desktop-bridge";
import { addDamagedGood, clearDefectReturnDamage, deleteDamagedGoodsForInvoice, deleteDamagedGoodsForReturn, isDefectReason } from "@/lib/damaged-goods";
import type { Category, Movement, Product } from "./catalog";
import type { Customer, ShiftSale } from "./pos-data";
import { round2, type PaymentMethod } from "./pos";
import { paymentError, purchaseDraftError, returnLineRefund } from "./sales";
import type { InvoiceDetails, ReturnResult, ReturnRow } from "./sales-data";

const round3 = (value: number) => Math.round(value * 1000) / 1000;

type StoredRecord = Record<string, unknown>;

function asStoredRecord(value: unknown): StoredRecord | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as StoredRecord)
    : null;
}

function firstStoredString(record: StoredRecord, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  return undefined;
}

function firstStoredNumber(record: StoredRecord, keys: string[]): number | undefined {
  for (const key of keys) {
    const value = record[key];
    const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function storedPaymentMethod(value: unknown): PaymentMethod {
  const candidate = String(value ?? "");
  const aliases: Record<string, PaymentMethod> = {
    cash: "cash",
    card: "card",
    wallet: "wallet",
    instapay: "instapay",
    transfer: "transfer",
    credit: "credit",
    deferred: "credit",
    "آجل": "credit",
    نقدي: "cash",
    "نقداً": "cash",
    "بطاقة": "card",
    "محفظة": "wallet",
    "انستا باي": "instapay",
    "إنستا باي": "instapay",
    تحويل: "transfer",
  };
  const method = aliases[candidate.toLowerCase()];
  if (!method) {
    throw new Error(`طريقة الدفع في إحدى الفواتير القديمة غير معروفة: ${candidate || "فارغة"}.`);
  }
  return method;
}

function normalizeStoredInvoice(value: unknown, index: number): { invoice: InvoiceDetails; migrated: boolean } {
  const top = asStoredRecord(value);
  if (!top) {
    throw new Error(`سجل الفاتورة رقم ${index + 1} في النسخة الاحتياطية ليس كائن بيانات صالحًا.`);
  }

  const wrapped = asStoredRecord(top.invoice) ?? top;
  const sale =
    asStoredRecord(wrapped.sale) ??
    asStoredRecord(wrapped.sale_data) ??
    asStoredRecord(wrapped.saleData) ??
    wrapped;

  const invoiceNo = firstStoredNumber(sale, ["invoice_no", "invoiceNo", "number"]) ??
    firstStoredNumber(wrapped, ["invoice_no", "invoiceNo", "number"]);
  if (invoiceNo === undefined || invoiceNo <= 0) {
    throw new Error(`تعذر تحديد رقم الفاتورة في السجل القديم رقم ${index + 1}. لم يتم حذف أو استبدال بيانات النسخة.`);
  }

  const id =
    firstStoredString(sale, ["id", "sale_id", "saleId"]) ??
    firstStoredString(wrapped, ["id", "sale_id", "saleId"]) ??
    `legacy-invoice-${invoiceNo}`;
  const createdAt =
    firstStoredString(sale, ["created_at", "createdAt", "date"]) ??
    firstStoredString(wrapped, ["created_at", "createdAt", "date"]);
  if (!createdAt || !Number.isFinite(Date.parse(createdAt))) {
    throw new Error(`تاريخ الفاتورة #${invoiceNo} غير صالح في النسخة الاحتياطية القديمة.`);
  }

  const itemsValue = wrapped.items ?? wrapped.sale_items ?? wrapped.saleItems ?? wrapped.invoice_items;
  if (itemsValue !== undefined && !Array.isArray(itemsValue)) {
    throw new Error(`تفاصيل أصناف الفاتورة #${invoiceNo} ليست قائمة صالحة.`);
  }
  const items = ((itemsValue as unknown[] | undefined) ?? []).map((rawItem, itemIndex) => {
    const item = asStoredRecord(rawItem);
    if (!item) {
      throw new Error(`أحد أصناف الفاتورة #${invoiceNo} غير صالح.`);
    }
    const quantity = firstStoredNumber(item, ["quantity", "qty"]) ?? 0;
    const unitPrice = firstStoredNumber(item, ["unit_price", "unitPrice", "price"]) ?? 0;
    const lineTotal = firstStoredNumber(item, ["line_total", "lineTotal", "total"]) ?? unitPrice * quantity;
    const unitCost = firstStoredNumber(item, ["unit_cost", "unitCost", "cost"]);
    return {
      ...item,
      id: firstStoredString(item, ["id", "sale_item_id", "saleItemId"]) ?? `${id}-item-${itemIndex + 1}`,
      product_id: firstStoredString(item, ["product_id", "productId"]) ?? null,
      product_name: firstStoredString(item, ["product_name", "productName", "name"]) ?? "صنف من نسخة قديمة",
      unit: firstStoredString(item, ["unit"]) ?? "قطعة",
      unit_price: unitPrice,
      ...(unitCost !== undefined ? { unit_cost: unitCost } : {}),
      batch_id: firstStoredString(item, ["batch_id", "batchId"]) ?? null,
      quantity,
      line_total: lineTotal,
      returned_quantity: firstStoredNumber(item, ["returned_quantity", "returnedQuantity"]) ?? 0,
    };
  });

  const returnsValue = wrapped.returns ?? wrapped.sale_returns ?? wrapped.saleReturns;
  if (returnsValue !== undefined && !Array.isArray(returnsValue)) {
    throw new Error(`مرتجعات الفاتورة #${invoiceNo} ليست قائمة صالحة.`);
  }
  const returns = ((returnsValue as unknown[] | undefined) ?? []).map((rawReturn, returnIndex) => {
    const entry = asStoredRecord(rawReturn);
    if (!entry) throw new Error(`أحد المرتجعات المرتبطة بالفاتورة #${invoiceNo} غير صالح.`);
    const returnItemsValue = entry.items ?? entry.return_items ?? [];
    if (!Array.isArray(returnItemsValue)) {
      throw new Error(`أصناف المرتجع رقم ${returnIndex + 1} للفاتورة #${invoiceNo} غير صالحة.`);
    }
    return {
      ...entry,
      id: firstStoredString(entry, ["id", "return_id", "returnId"]) ?? `${id}-return-${returnIndex + 1}`,
      return_no: firstStoredNumber(entry, ["return_no", "returnNo"]) ?? returnIndex + 1,
      created_at: firstStoredString(entry, ["created_at", "createdAt"]) ?? createdAt,
      total: firstStoredNumber(entry, ["total", "amount"]) ?? 0,
      refund_method: storedPaymentMethod(entry.refund_method ?? entry.refundMethod ?? sale.payment_method),
      reason: firstStoredString(entry, ["reason"]) ?? "",
      cashier_name: firstStoredString(entry, ["cashier_name", "cashierName"]) ?? "",
      items: (returnItemsValue as unknown[]).map((rawLine) => {
        const line = asStoredRecord(rawLine);
        if (!line) throw new Error(`صنف مرتجع غير صالح في الفاتورة #${invoiceNo}.`);
        return {
          sale_item_id: firstStoredString(line, ["sale_item_id", "saleItemId"]),
          product_name: firstStoredString(line, ["product_name", "productName", "name"]) ?? "صنف",
          quantity: firstStoredNumber(line, ["quantity", "qty"]) ?? 0,
          refund_amount: firstStoredNumber(line, ["refund_amount", "refundAmount", "amount"]) ?? 0,
        };
      }),
    };
  });

  const total =
    firstStoredNumber(sale, ["total", "grand_total", "grandTotal"]) ??
    items.reduce((sum, item) => sum + item.line_total, 0);
  const refunded = firstStoredNumber(wrapped, ["refunded", "refunded_total", "refundedTotal"]) ??
    returns.reduce((sum, entry) => sum + entry.total, 0);
  const invoice: InvoiceDetails = {
    ...wrapped,
    sale: {
      ...sale,
      id,
      invoice_no: invoiceNo,
      created_at: createdAt,
      payment_method: storedPaymentMethod(sale.payment_method ?? sale.paymentMethod),
      subtotal: firstStoredNumber(sale, ["subtotal", "sub_total", "subTotal"]) ?? total,
      discount: firstStoredNumber(sale, ["discount", "discount_amount", "discountAmount"]) ?? 0,
      total,
      paid_amount: firstStoredNumber(sale, ["paid_amount", "paidAmount", "paid"]) ?? total,
      change_amount: firstStoredNumber(sale, ["change_amount", "changeAmount", "change"]) ?? 0,
      cashier_name: firstStoredString(sale, ["cashier_name", "cashierName"]) ?? "الكاشير",
      customer_id: firstStoredString(sale, ["customer_id", "customerId"]) ?? null,
      customer_name: firstStoredString(sale, ["customer_name", "customerName"]) ?? null,
      customer_phone: firstStoredString(sale, ["customer_phone", "customerPhone"]) ?? null,
    },
    items,
    returns,
    refunded,
  };

  const canonical =
    Boolean(asStoredRecord(top.sale)) &&
    Array.isArray(top.items) &&
    Array.isArray(top.returns) &&
    typeof asStoredRecord(top.sale)?.id === "string" &&
    typeof asStoredRecord(top.sale)?.invoice_no === "number" &&
    typeof asStoredRecord(top.sale)?.created_at === "string";
  return { invoice, migrated: !canonical };
}


/** Validates and converts supported legacy invoice snapshot formats without touching storage. */
export function normalizeMockInvoiceBackupJson(raw: string): string {
  const { invoices } = parseStoredInvoices(raw);
  return JSON.stringify(invoices);
}

function parseStoredInvoices(raw: string): { invoices: InvoiceDetails[]; migrated: boolean } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error("بيانات الفواتير في النسخة الاحتياطية تالفة ولا يمكن قراءتها. احتفظ بالملف الأصلي قبل أي محاولة استعادة أخرى.", { cause: error });
  }

  let records: unknown[];
  if (Array.isArray(parsed)) {
    records = parsed;
  } else {
    const wrapper = asStoredRecord(parsed);
    if (!wrapper) throw new Error("تنسيق سجل الفواتير في النسخة الاحتياطية غير مدعوم.");
    const nested = wrapper.invoices ?? wrapper.records ?? wrapper.data;
    if (Array.isArray(nested)) records = nested;
    else if (wrapper.sale || wrapper.sale_data || wrapper.invoice_no || wrapper.invoiceNo) records = [wrapper];
    else {
      const values = Object.values(wrapper);
      if (values.length > 0 && values.every((entry) => asStoredRecord(entry) !== null)) records = values;
      else throw new Error("لم يتم العثور على قائمة فواتير معروفة داخل النسخة الاحتياطية.");
    }
  }

  const normalized = records.map(normalizeStoredInvoice);
  return {
    invoices: normalized.map((entry) => entry.invoice),
    migrated: !Array.isArray(parsed) || normalized.some((entry) => entry.migrated),
  };
}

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


function safeWriteStorage(key: string, value: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    localStorage.setItem(key, value);
    void syncSnapshotToDesktopDisk();
    return true;
  } catch (err) {
    console.error("Storage write failed:", key, err);
    throw new Error(`تعذر حفظ البيانات على هذا الجهاز (${key}). أوقف العملية وأعد المحاولة.`, { cause: err });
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
    if (!key || !(key === STORAGE_SALES_KEY || key.startsWith(`${STORAGE_SALES_KEY}:`))) {
      continue;
    }
    const raw = localStorage.getItem(key);
    if (raw === null) continue;

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      throw new Error(`سجل مبيعات الوردية (${key}) تالف في النسخة المستعادة.`, { cause: error });
    }
    const records = Array.isArray(parsed)
      ? parsed
      : asStoredRecord(parsed) && Array.isArray((parsed as StoredRecord).sales)
        ? ((parsed as StoredRecord).sales as unknown[])
        : null;
    if (!records) {
      throw new Error(`تنسيق سجل مبيعات الوردية (${key}) غير مدعوم؛ لم يتم تجاهل البيانات.`);
    }

    for (const [index, value] of records.entries()) {
      const record = asStoredRecord(value);
      if (!record) throw new Error(`سجل بيع رقم ${index + 1} في الوردية (${key}) غير صالح.`);
      const id = firstStoredString(record, ["id", "sale_id", "saleId"]);
      const invoiceNo = firstStoredNumber(record, ["invoice_no", "invoiceNo"]);
      const createdAt = firstStoredString(record, ["created_at", "createdAt"]);
      const amount = firstStoredNumber(record, ["total", "amount", "grand_total"]);
      if (!id || invoiceNo === undefined || !createdAt || !Number.isFinite(Date.parse(createdAt)) || amount === undefined) {
        throw new Error(`بيانات الفاتورة رقم ${invoiceNo ?? index + 1} في سجل الوردية (${key}) ناقصة أو غير صالحة.`);
      }
      all.push({
        id,
        invoice_no: invoiceNo,
        created_at: createdAt,
        payment_method: storedPaymentMethod(record.payment_method ?? record.paymentMethod),
        total: amount,
      });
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
          const map = JSON.parse(raw) as Record<string, { displayStock: number; warehouseStock: number }>;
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
      } catch (error) {
        if (error instanceof Error && error.message.startsWith("تعذر حفظ البيانات على هذا الجهاز")) {
          throw error;
        }
        console.warn("Stock split map could not be read; retained the product total only.", error);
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
const STORAGE_CANCELLED_INVOICES_KEY = "liv:mock-cancelled-invoices";
const STORAGE_CANCELLED_RETURNS_KEY = "liv:mock-cancelled-returns";

export interface MockCancelledReturn {
  id: string;
  invoiceNo: number;
  returnNo: number;
  cancelledAt: string;
  cancelledBy: string;
  reason: string;
  status?: "pending" | "cancelled";
  invoice: InvoiceDetails;
}

export function getMockCancelledReturns(): MockCancelledReturn[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_CANCELLED_RETURNS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed as MockCancelledReturn[] : [];
  } catch {
    return [];
  }
}

export interface MockCancelledInvoice {
  id: string;
  invoice: InvoiceDetails;
  cancelledAt: string;
  cancelledBy: string;
  reason: string;
  status?: "pending" | "cancelled";
}

export function getMockCancelledInvoices(): MockCancelledInvoice[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_CANCELLED_INVOICES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed as MockCancelledInvoice[] : [];
  } catch {
    return [];
  }
}

export function getMockInvoices(): InvoiceDetails[] {
  if (typeof window === "undefined") return [];
  let raw: string | null;
  try {
    raw = localStorage.getItem(STORAGE_MOCK_INVOICES_KEY);
  } catch (error) {
    throw new Error("تعذر قراءة سجل الفواتير المحلي.", { cause: error });
  }
  if (raw === null) return [];

  const { invoices, migrated } = parseStoredInvoices(raw);
  if (migrated) {
    safeWriteStorage(STORAGE_MOCK_INVOICES_KEY, JSON.stringify(invoices));
  }
  return invoices;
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

const roundReturnQuantity = (value: number) => Math.round(value * 1000) / 1000;

export function addMockReturn(
  saleId: string,
  itemsToReturn: { sale_item_id: string; quantity: number }[],
  reason: string,
  cashierName: string,
): ReturnResult {
  const invoices = getMockInvoices();
  const invIdx = invoices.findIndex((entry) => entry.sale.id === saleId);
  const invoice = invIdx >= 0 ? invoices[invIdx] : undefined;
  if (!invoice) throw new Error("تعذر العثور على الفاتورة المطلوبة للمرتجع");
  if (!Array.isArray(itemsToReturn) || itemsToReturn.length === 0) {
    throw new Error("اختر صنفاً واحداً على الأقل للمرتجع.");
  }

  // Validate and consolidate every line before changing stock or writing any records.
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
    const quantity = roundReturnQuantity(request.quantity);
    if (quantity <= 0) throw new Error("كمية المرتجع أقل من أقل وحدة مدعومة.");
    const merged = roundReturnQuantity((requestedByItem.get(request.sale_item_id) ?? 0) + quantity);
    requestedByItem.set(request.sale_item_id, merged);
  }

  const itemById = new Map(invoice.items.map((item) => [item.id, item]));
  for (const [saleItemId, quantity] of requestedByItem) {
    const item = itemById.get(saleItemId);
    if (!item) throw new Error("أحد الأصناف المطلوبة لا ينتمي إلى الفاتورة المحددة.");
    const remaining = roundReturnQuantity(
      Math.max(0, Number(item.quantity) - Number(item.returned_quantity ?? 0)),
    );
    if (quantity > remaining + 0.0001) {
      throw new Error(`الكمية المرتجعة من "${item.product_name}" أكبر من المتبقي في الفاتورة.`);
    }
  }

  const currentRefunded = round2(Number(invoice.refunded) || 0);
  const maximumRefund = round2(Math.max(0, Number(invoice.sale.total) - currentRefunded));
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
      Number(item.unit_price),
      quantity,
      Number(invoice.sale.subtotal),
      Number(invoice.sale.total),
    );
    totalRefund = round2(totalRefund + lineRefund);
    returnLines.push({
      sale_item_id: item.id,
      product_name: item.product_name,
      quantity,
      refund_amount: lineRefund,
    });
  }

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

  const existingReturns = getMockReturns();
  const returnNo =
    existingReturns.length > 0
      ? Math.max(...existingReturns.map((entry) => entry.return_no)) + 1
      : 101;
  const returnId = "mock-ret-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6);
  const nowIso = new Date().toISOString();

  // All quantities and refund values are valid. Apply inventory effects only now.
  const updatedItems = invoice.items.map((item) => {
    const quantity = requestedByItem.get(item.id);
    if (quantity === undefined) return item;

    if (
      item.product_id &&
      !item.product_id.startsWith("custom-") &&
      !item.product_id.startsWith("service-")
    ) {
      if (isDefectReason(reason)) {
        const product = getMockProducts().find((entry) => entry.id === item.product_id);
        addDamagedGood({
          productId: item.product_id,
          productName: item.product_name,
          quantity,
          unitCost:
            item.unit_cost !== undefined ? Number(item.unit_cost) : (product?.cost ?? 0),
          unitPrice: item.unit_price,
          source: "return_defect",
          reason: reason.trim() || "عيب تصنيع",
          invoiceNo: invoice.sale.invoice_no,
          returnId,
        });
        addMockMovement({
          product_id: item.product_id,
          movement_type: "out",
          quantity,
          reason: `هالك / عيب تصنيع (مرتجع #${returnNo} لفاتورة #${invoice.sale.invoice_no} — لا يُعاد للمخزون)`,
        });
      } else {
        adjustMockStock(item.product_id, quantity);
        restoreBatchQuantity(item.product_id, quantity, item.batch_id, {
          label: `مرتجع من فاتورة #${invoice.sale.invoice_no}`,
          sellPrice: Number(item.unit_price),
          costPrice: Number(item.unit_cost ?? 0),
          createdAt: invoice.sale.created_at,
        });
        addMockMovement({
          product_id: item.product_id,
          movement_type: "in",
          quantity,
          reason: `مرتجع #${returnNo} لفاتورة #${invoice.sale.invoice_no}${reason ? ` — ${reason}` : ""}`,
        });
      }
    }

    return {
      ...item,
      returned_quantity: roundReturnQuantity(Number(item.returned_quantity ?? 0) + quantity),
    };
  });

  const refundMethod = invoice.sale.payment_method;
  const updatedInvoice: InvoiceDetails = {
    ...invoice,
    items: updatedItems,
    refunded: round2(currentRefunded + totalRefund),
    returns: [
      {
        id: returnId,
        return_no: returnNo,
        created_at: nowIso,
        total: totalRefund,
        refund_method: refundMethod,
        reason,
        cashier_name: cashierName,
        items: returnLines,
      },
      ...(invoice.returns ?? []),
    ],
  };
  const newReturn = updatedInvoice.returns[0]!;
  invoices[invIdx] = updatedInvoice;
  saveMockInvoices(invoices);

  const newReturnRow: ReturnRow = {
    id: returnId,
    return_no: newReturn.return_no,
    invoice_no: invoice.sale.invoice_no,
    created_at: nowIso,
    total: totalRefund,
    refund_method: refundMethod,
    reason,
    cashier_name: cashierName,
  };
  saveMockReturns([newReturnRow, ...getMockReturns()]);

  return {
    return_id: returnId,
    return_no: newReturn.return_no,
    invoice_no: invoice.sale.invoice_no,
    total: totalRefund,
    refund_method: refundMethod,
  };
}

/**
 * Removes one local return and reverses only the effects created by that return.
 * The original sale remains intact; normal returned stock is taken back out of stock.
 */
export function deleteMockReturn(
  returnId: string,
  cancelledBy = "إدارة النظام",
): {
  ok: boolean;
  invoiceNo?: number;
  returnNo?: number;
  reversedItems: number;
} {
  if (typeof window === "undefined") {
    return { ok: false, reversedItems: 0 };
  }

  const invoices = getMockInvoices();
  const invoiceIndex = invoices.findIndex((entry) =>
    (entry.returns ?? []).some((item) => item.id === returnId),
  );
  if (invoiceIndex < 0) return { ok: false, reversedItems: 0 };

  const invoice = invoices[invoiceIndex]!;
  const targetReturn = (invoice.returns ?? []).find((item) => item.id === returnId);
  if (!targetReturn) return { ok: false, reversedItems: 0 };

  const archivedReturns = getMockCancelledReturns();
  // Never repeat stock reversal if a prior attempt already wrote an audit record.
  if (archivedReturns.some((entry) => entry.id === returnId)) {
    return {
      ok: false,
      invoiceNo: invoice.sale.invoice_no,
      returnNo: targetReturn.return_no,
      reversedItems: 0,
    };
  }
  const auditEntry: MockCancelledReturn = {
    id: returnId,
    invoiceNo: invoice.sale.invoice_no,
    returnNo: targetReturn.return_no,
    cancelledAt: new Date().toISOString(),
    cancelledBy,
    reason: "إلغاء إداري للمرتجع",
    status: "pending",
    invoice,
  };
  if (!safeWriteStorage(STORAGE_CANCELLED_RETURNS_KEY, JSON.stringify([auditEntry, ...archivedReturns]))) {
    return {
      ok: false,
      invoiceNo: invoice.sale.invoice_no,
      returnNo: targetReturn.return_no,
      reversedItems: 0,
    };
  }

  const isDefect = isDefectReason(targetReturn.reason ?? "");
  const reversedLines: Array<{ productId: string; quantity: number; batchId?: string | null }> = [];
  let reversedItems = 0;

  for (const line of targetReturn.items ?? []) {
    const saleItem =
      invoice.items.find((item) => item.id === line.sale_item_id) ??
      invoice.items.find((item) => item.product_name === line.product_name);
    if (
      !saleItem?.product_id ||
      saleItem.product_id.startsWith("custom-") ||
      saleItem.product_id.startsWith("service-")
    ) {
      continue;
    }

    const quantity = Math.max(0, Number(line.quantity) || 0);
    if (quantity <= 0) continue;

    if (!isDefect) {
      adjustMockStock(saleItem.product_id, -quantity);
      deductBatchesAfterSale([
        { productId: saleItem.product_id, quantity, batchId: saleItem.batch_id },
      ]);
      reversedLines.push({
        productId: saleItem.product_id,
        quantity,
        batchId: saleItem.batch_id,
      });
    }
    reversedItems++;
  }

  // Remove inventory movement records that were created specifically for this return.
  const returnMarker = `مرتجع #${targetReturn.return_no} لفاتورة #${invoice.sale.invoice_no}`;
  const movements = getMockMovements();
  const keptMovements = movements.filter((move) => !move.reason.includes(returnMarker));
  if (keptMovements.length !== movements.length) saveMockMovements(keptMovements);

  // Remove this return's defective-goods entry. Legacy entries without returnId
  // are deliberately preserved here because they cannot be safely attributed.
  deleteDamagedGoodsForReturn(returnId, {
    invoiceNo: invoice.sale.invoice_no,
    reason: targetReturn.reason.trim() || "عيب تصنيع",
    items: (targetReturn.items ?? []).flatMap((line) => {
      const item =
        invoice.items.find((entry) => entry.id === line.sale_item_id) ??
        invoice.items.find((entry) => entry.product_name === line.product_name);
      if (
        !item?.product_id ||
        item.product_id.startsWith("custom-") ||
        item.product_id.startsWith("service-")
      ) {
        return [];
      }
      return [{ productId: item.product_id, quantity: line.quantity }];
    }),
  });

  // Keep an auditable compensating movement for normal returns whose stock
  // was physically restored, rather than silently erasing inventory history.
  for (const line of reversedLines) {
    addMockMovement({
      product_id: line.productId,
      movement_type: "out",
      quantity: line.quantity,
      reason: `عكس حذف المرتجع #${targetReturn.return_no} لفاتورة #${invoice.sale.invoice_no}`,
    });
  }

  const returnedBySaleItem = new Map<string, number>();
  for (const line of targetReturn.items ?? []) {
    const saleItem =
      invoice.items.find((item) => item.id === line.sale_item_id) ??
      invoice.items.find((item) => item.product_name === line.product_name);
    if (!saleItem) continue;
    returnedBySaleItem.set(
      saleItem.id,
      (returnedBySaleItem.get(saleItem.id) ?? 0) + (Number(line.quantity) || 0),
    );
  }

  const updatedInvoice: InvoiceDetails = {
    ...invoice,
    items: invoice.items.map((item) => ({
      ...item,
      returned_quantity: Math.max(
        0,
        round2(
          Number(item.returned_quantity ?? 0) -
            (returnedBySaleItem.get(item.id) ?? 0),
        ),
      ),
    })),
    returns: (invoice.returns ?? []).filter((item) => item.id !== returnId),
    refunded: round2(Math.max(0, Number(invoice.refunded ?? 0) - Number(targetReturn.total ?? 0))),
  };
  invoices[invoiceIndex] = updatedInvoice;
  saveMockInvoices(invoices);
  saveMockReturns(getMockReturns().filter((entry) => entry.id !== returnId));

  const finalizedReturnArchive = getMockCancelledReturns().map((entry) =>
    entry.id === returnId ? { ...entry, status: "cancelled" as const } : entry,
  );
  if (!safeWriteStorage(STORAGE_CANCELLED_RETURNS_KEY, JSON.stringify(finalizedReturnArchive))) {
    return {
      ok: false,
      invoiceNo: invoice.sale.invoice_no,
      returnNo: targetReturn.return_no,
      reversedItems,
    };
  }

  return {
    ok: true,
    invoiceNo: invoice.sale.invoice_no,
    returnNo: targetReturn.return_no,
    reversedItems,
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
  /** Links a POS expense/deposit mirror to its auditable treasury event. */
  treasury_event_id?: string;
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

export function saveMockExpenses(list: ExpenseRecord[]): boolean {
  if (typeof window === "undefined") return false;
  return safeWriteStorage(STORAGE_EXPENSES_KEY, JSON.stringify(list));
}

export function addMockExpense(input: Omit<ExpenseRecord, "id" | "created_at">): ExpenseRecord {
  const title = input.title.trim();
  const amount = Number(input.amount);
  if (!title) throw new Error("بيان المصروف أو الإيداع مطلوب.");
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("مبلغ المصروف أو الإيداع يجب أن يكون أكبر من صفر.");
  }
  const current = getMockExpenses();
  const item: ExpenseRecord = {
    ...input,
    title,
    amount: round2(amount),
    id: "exp-" + Date.now(),
    created_at: new Date().toISOString(),
  };
  if (!saveMockExpenses([item, ...current])) {
    throw new Error("تعذر حفظ المصروف أو الإيداع. لم يتم اعتماد الحركة.");
  }
  return item;
}

export function deleteMockExpense(id: string): boolean {
  return saveMockExpenses(getMockExpenses().filter((e) => e.id !== id));
}

function restoreExpensesStorage(previous: string | null): void {
  if (previous === null) localStorage.removeItem(STORAGE_EXPENSES_KEY);
  else localStorage.setItem(STORAGE_EXPENSES_KEY, previous);
}

/** Adds a standalone expense only after Windows SQLite confirms the full snapshot. */
export async function addMockExpenseDurable(
  input: Omit<ExpenseRecord, "id" | "created_at">,
): Promise<ExpenseRecord> {
  const previous = localStorage.getItem(STORAGE_EXPENSES_KEY);
  const item = addMockExpense(input);
  if (!isDesktopApp() || (await syncSnapshotToDesktopDisk())) return item;

  restoreExpensesStorage(previous);
  if (isDesktopApp() && !(await syncSnapshotToDesktopDisk())) {
    throw new Error("تعذر حفظ المصروف أو تأكيد استعادة البيانات السابقة على القرص.");
  }
  throw new Error("تعذر تأكيد حفظ المصروف على قاعدة البيانات المحلية؛ لم يتم اعتماد العملية.");
}

/** Deletes a standalone expense only after the deletion is durable on Windows. */
export async function deleteMockExpenseDurable(id: string): Promise<boolean> {
  const current = getMockExpenses();
  if (!current.some((expense) => expense.id === id)) return false;
  const previous = localStorage.getItem(STORAGE_EXPENSES_KEY);
  if (!deleteMockExpense(id)) {
    throw new Error("تعذر تحديث سجل المصروفات المحلي.");
  }
  if (!isDesktopApp() || (await syncSnapshotToDesktopDisk())) return true;

  restoreExpensesStorage(previous);
  if (isDesktopApp() && !(await syncSnapshotToDesktopDisk())) {
    throw new Error("تعذر حذف المصروف أو تأكيد استعادة البيانات السابقة على القرص.");
  }
  throw new Error("تعذر تأكيد حذف المصروف على قاعدة البيانات المحلية؛ تمت استعادة السجل.");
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
  method: Exclude<PaymentMethod, "credit">;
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
  method: Exclude<PaymentMethod, "credit">,
  note: string,
) {
  const customer = getMockCustomers().find((entry) => entry.id === customerId);
  if (!customer) throw new Error("العميل المحدد غير موجود.");
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) throw new Error("مبلغ التحصيل يجب أن يكون أكبر من صفر.");

  const all = getMockCustomerPayments();
  const customerInvoices = getMockInvoices().filter(
    (invoice) => invoice.sale.customer_id === customerId && invoice.sale.payment_method === "credit",
  );
  const creditTotal = round2(
    customerInvoices.reduce(
      (sum, invoice) => sum + Math.max(0, Number(invoice.sale.total) - Number(invoice.refunded ?? 0)),
      0,
    ),
  );
  const paidTotal = round2(
    all.filter((payment) => payment.customer_id === customerId).reduce((sum, payment) => sum + Number(payment.amount), 0),
  );
  const owed = round2(Math.max(0, creditTotal - paidTotal));
  const validationError = paymentError(value, owed);
  if (validationError) throw new Error(validationError);

  const nextNo = all.length > 0 ? Math.max(...all.map((payment) => payment.payment_no)) + 1 : 501;
  const entry: MockCustPayment = {
    id: "cpay-" + Date.now(),
    customer_id: customerId,
    payment_no: nextNo,
    amount: round2(value),
    method,
    note: note.trim(),
    created_at: new Date().toISOString(),
  };
  safeWriteStorage(STORAGE_CUST_PAYMENTS_KEY, JSON.stringify([entry, ...all]));
  return { payment_no: nextNo, balance: round2(owed - value) };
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
  method: Exclude<PaymentMethod, "credit">;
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
  method: "cash" | "card" | "wallet";
  supplierRef: string;
  invoiceDate: string;
  notes: string;
}) {
  const supplier = getMockSuppliers().find((entry) => entry.id === input.supplierId);
  if (!supplier) throw new Error("المورد المحدد غير موجود.");
  if (!supplier.is_active) throw new Error("لا يمكن تسجيل فاتورة شراء لمورد موقوف.");
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error("أضف صنفاً واحداً على الأقل إلى فاتورة الشراء.");
  }

  const products = getMockProducts();
  const byId = new Map(products.map((product) => [product.id, product]));
  const preparedItems = input.items.map((item) => {
    const product = byId.get(item.product_id);
    const quantity = Number(item.quantity);
    const unitCost = Number(item.unit_cost);
    if (!product) throw new Error("أحد أصناف فاتورة الشراء غير موجود في قائمة المنتجات.");
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new Error("كمية الشراء يجب أن تكون أكبر من صفر.");
    }
    if (!Number.isFinite(unitCost) || unitCost < 0) {
      throw new Error("سعر شراء الصنف غير صالح.");
    }
    return {
      product,
      quantity,
      unitCost,
      lineTotal: round2(quantity * unitCost),
    };
  });

  const total = round2(preparedItems.reduce((sum, item) => sum + item.lineTotal, 0));
  const paid = Number(input.paid);
  const draftError = purchaseDraftError(
    preparedItems.map((item) => ({
      productId: item.product.id,
      quantity: item.quantity,
      unitCost: item.unitCost,
    })),
    paid,
  );
  if (draftError) throw new Error(draftError);
  if (!Number.isFinite(paid) || paid < 0 || paid > total + 0.001) {
    throw new Error("المبلغ المدفوع يجب أن يكون بين صفر وإجمالي فاتورة الشراء.");
  }

  const allPurchases = getMockSupplierPurchases();
  const nextNo =
    allPurchases.length > 0 ? Math.max(...allPurchases.map((entry) => entry.purchase_no)) + 1 : 201;
  const resolvedItems = preparedItems.map(({ product, quantity, unitCost, lineTotal }) => {
    adjustMockStock(product.id, quantity);
    addMockMovement({
      product_id: product.id,
      movement_type: "in",
      quantity,
      reason: `فاتورة شراء #${nextNo}`,
    });
    return {
      product_name: product.name,
      unit: product.unit,
      quantity,
      unit_cost: unitCost,
      line_total: lineTotal,
    };
  });

  const record: MockPurchaseRecord = {
    id: "purch-" + Date.now(),
    supplier_id: input.supplierId,
    purchase_no: nextNo,
    supplier_ref: input.supplierRef.trim(),
    invoice_date: input.invoiceDate,
    total,
    paid: round2(paid),
    notes: input.notes.trim(),
    items: resolvedItems,
  };
  safeWriteStorage(STORAGE_SUPP_PURCHASES_KEY, JSON.stringify([record, ...allPurchases]));

  // Increase purchases first, then post the payment once against the new payable balance.
  const suppliers = getMockSuppliers();
  const updatedSuppliers = suppliers.map((entry) => {
    if (entry.id !== input.supplierId) return entry;
    const purchasesTotal = round2(entry.purchases_total + total);
    return {
      ...entry,
      purchases_count: entry.purchases_count + 1,
      purchases_total: purchasesTotal,
      balance: round2(purchasesTotal - entry.paid_total),
      last_purchase_at: new Date().toISOString(),
    };
  });
  safeWriteStorage(STORAGE_SUPPLIERS_KEY, JSON.stringify(updatedSuppliers));

  if (paid > 0) {
    recordMockSupplierPayment(
      input.supplierId,
      round2(paid),
      input.method,
      `دفعة فاتورة شراء #${nextNo}`,
    );
  }

  return { purchase_no: nextNo, total, remaining: round2(Math.max(0, total - paid)) };
}

export function recordMockSupplierPayment(
  supplierId: string,
  amount: number,
  method: Exclude<PaymentMethod, "credit">,
  note: string,
) {
  const suppliers = getMockSuppliers();
  const supplier = suppliers.find((entry) => entry.id === supplierId);
  if (!supplier) throw new Error("المورد المحدد غير موجود.");
  const value = Number(amount);
  const owed = round2(Math.max(0, Number(supplier.purchases_total) - Number(supplier.paid_total)));
  const validationError = paymentError(value, owed);
  if (validationError) throw new Error(validationError);

  const all = getMockSupplierPayments();
  const nextNo = all.length > 0 ? Math.max(...all.map((payment) => payment.payment_no)) + 1 : 301;
  const entry: MockSupplierPayRecord = {
    id: "spay-" + Date.now(),
    supplier_id: supplierId,
    payment_no: nextNo,
    created_at: new Date().toISOString(),
    method,
    amount: round2(value),
    note: note.trim(),
  };
  safeWriteStorage(STORAGE_SUPP_PAYMENTS_KEY, JSON.stringify([entry, ...all]));

  const updated = suppliers.map((current) => {
    if (current.id !== supplierId) return current;
    const paidTotal = round2(current.paid_total + value);
    return {
      ...current,
      paid_total: paidTotal,
      balance: round2(current.purchases_total - paidTotal),
    };
  });
  safeWriteStorage(STORAGE_SUPPLIERS_KEY, JSON.stringify(updated));
  return { payment_no: nextNo, balance: round2(Math.max(0, owed - value)) };
}

/** Completely removes an invoice and all related records (shift sale, returns, movements)
 *  and restores the unreturned sold quantities back to product stock. */
export function deleteMockInvoiceCompletely(
  invoiceIdOrNo: string | number,
  cancelledBy = "إدارة النظام",
  reason = "إلغاء إداري للفاتورة",
): {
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
  // Older local sales may exist only in the shift-sales map, without full invoice lines.
  const legacySale = target
    ? undefined
    : getAllMockSales().find(
        (sale) =>
          sale.id === invoiceIdOrNo ||
          (typeof invoiceIdOrNo === "number" && sale.invoice_no === invoiceIdOrNo),
      );
  const archivedInvoice = target ?? (legacySale ? getMockInvoiceByNo(legacySale.invoice_no) : null);
  const targetId =
    target?.sale.id ??
    legacySale?.id ??
    (typeof invoiceIdOrNo === "string" ? invoiceIdOrNo : "");
  const targetNo =
    target?.sale.invoice_no ??
    legacySale?.invoice_no ??
    (typeof invoiceIdOrNo === "number" ? invoiceIdOrNo : undefined);

  if (archivedInvoice && targetId) {
    const archived = getMockCancelledInvoices();
    // An existing archive can mean an earlier attempt was interrupted after stock
    // changes began. Do not repeat the reversal automatically.
    if (archived.some((entry) => entry.id === targetId)) {
      return { ok: false, invoiceNo: targetNo, restoredItems: 0 };
    }
    const auditEntry: MockCancelledInvoice = {
      id: targetId,
      invoice: archivedInvoice,
      cancelledAt: new Date().toISOString(),
      cancelledBy,
      reason: reason.trim() || "إلغاء إداري للفاتورة",
      status: "pending",
    };
    if (!safeWriteStorage(STORAGE_CANCELLED_INVOICES_KEY, JSON.stringify([auditEntry, ...archived]))) {
      return { ok: false, invoiceNo: targetNo, restoredItems: 0 };
    }
  } else if (targetId || targetNo !== undefined) {
    // An active sales record must never be removed if its audit snapshot cannot be reconstructed.
    return { ok: false, invoiceNo: targetNo, restoredItems: 0 };
  }

  let restoredItems = 0;
  // Quantities from normal returns are already back in stock. Defective returns
  // were not restored, so include them when restoring a fully deleted invoice.
  if (target) {
    const defectQtyBySaleItem = new Map<string, number>();
    for (const returnEntry of target.returns ?? []) {
      if (!isDefectReason(returnEntry.reason ?? "")) continue;
      for (const line of returnEntry.items ?? []) {
        if (!line.sale_item_id) continue;
        defectQtyBySaleItem.set(
          line.sale_item_id,
          (defectQtyBySaleItem.get(line.sale_item_id) ?? 0) + (Number(line.quantity) || 0),
        );
      }
    }

    for (const item of target.items) {
      if (!item.product_id) continue;
      if (item.product_id.startsWith("custom-") || item.product_id.startsWith("service-")) continue;
      const unreturnedQty = Math.max(
        0,
        Number(item.quantity ?? 0) - Number(item.returned_quantity ?? 0),
      );
      const defectiveReturnedQty = defectQtyBySaleItem.get(item.id) ?? 0;
      const restoreQty = round3(unreturnedQty + defectiveReturnedQty);
      if (restoreQty > 0) {
        adjustMockStock(item.product_id, restoreQty);
        restoreBatchQuantity(item.product_id, restoreQty, item.batch_id, {
          label: `إلغاء فاتورة #${target.sale.invoice_no}`,
          sellPrice: Number(item.unit_price),
          costPrice: Number(item.unit_cost ?? 0),
          createdAt: target.sale.created_at,
        });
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
    const targetNoText = String(targetNo);
    const nextMoves = moves.filter((move) => {
      if (!move.reason || !move.reason.includes("فاتورة")) return true;
      const match = move.reason.match(/فاتورة\s+#(\d+)/);
      return match?.[1] !== targetNoText;
    });
    if (nextMoves.length !== moves.length) {
      saveMockMovements(nextMoves);
    }
    deleteDamagedGoodsForInvoice(targetNo);
  }

  const finalizedInvoiceArchive = getMockCancelledInvoices().map((entry) =>
    entry.id === targetId ? { ...entry, status: "cancelled" as const } : entry,
  );
  if (!safeWriteStorage(STORAGE_CANCELLED_INVOICES_KEY, JSON.stringify(finalizedInvoiceArchive))) {
    return { ok: false, invoiceNo: targetNo, restoredItems };
  }

  return { ok: Boolean(targetId || targetNo !== undefined), invoiceNo: targetNo, restoredItems };
}

/** Owner-only: clears ALL invoices, shift sales, returns, and invoice-related movements. */
export function resetAllMockInvoices(
  cancelledBy = "إدارة النظام",
): { clearedInvoices: number; failedInvoices: number } {
  if (typeof window === "undefined") return { clearedInvoices: 0, failedInvoices: 0 };
  const invoices = getMockInvoices();
  const knownSaleIds = new Set(invoices.map((invoice) => invoice.sale.id));
  const legacySales = getAllMockSales().filter((sale) => !knownSaleIds.has(sale.id));
  let clearedInvoices = 0;
  let failedInvoices = 0;

  for (const invoice of invoices) {
    const result = deleteMockInvoiceCompletely(
      invoice.sale.id,
      cancelledBy,
      "إلغاء جماعي من شاشة الفواتير",
    );
    if (result.ok) clearedInvoices += 1;
    else failedInvoices += 1;
  }

  for (const sale of legacySales) {
    const result = deleteMockInvoiceCompletely(
      sale.id,
      cancelledBy,
      "إلغاء جماعي لسجل بيع قديم",
    );
    if (result.ok) clearedInvoices += 1;
    else failedInvoices += 1;
  }

  // Only clean orphaned legacy records after every invoice and old sales record has been archived.
  if (failedInvoices === 0) {
    resetAllMockSales();
    saveMockReturns([]);
    const moves = getMockMovements();
    const nextMoves = moves.filter((move) => !(move.reason && move.reason.includes("فاتورة")));
    if (nextMoves.length !== moves.length) saveMockMovements(nextMoves);
    clearDefectReturnDamage();
  }

  return { clearedInvoices, failedInvoices };
}
