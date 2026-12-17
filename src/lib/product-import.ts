import type { Category, Product } from "./catalog";

export interface IncomingProductRow {
  name: string;
  barcode: string | null;
  price: number;
  cost: number;
  stock: number;
  unit: string;
  min_stock: number;
  category_id: string | null;
  category_name: string | null;
  is_active: boolean;
}

export interface MatchedImportPair {
  incoming: IncomingProductRow;
  existing: Product;
  combinedStock: number;
}

export interface ProductImportAnalysis {
  totalParsed: number;
  skippedCount: number;
  newItems: IncomingProductRow[];
  matchedItems: MatchedImportPair[];
  allIncoming: IncomingProductRow[];
}

export const SAMPLE_PRODUCTS_JSON = [
  {
    name: "حليب جهينة كامل الدسم 1 لتر",
    barcode: "62230001001",
    category: "ألبان وأجبان",
    price: 42,
    cost: 36,
    stock: 20,
    unit: "علبة",
    min_stock: 10,
  },
  {
    name: "مكرونة الملكة 400 جم",
    barcode: "62230009999",
    category: "بقالة جافة",
    price: 18,
    cost: 14,
    stock: 50,
    unit: "كيس",
    min_stock: 12,
  },
];

function normalizeKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\u0640/g, "") // strip tatweel
    .replace(/\s+/g, " ");
}

function toNumber(raw: unknown, fallback = 0): number {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string") {
    const cleaned = raw.trim().replace(/,/g, "");
    const n = Number(cleaned);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

function toText(raw: unknown): string {
  if (typeof raw === "string") return raw.trim();
  if (typeof raw === "number" && Number.isFinite(raw)) return String(raw);
  return "";
}

function pick(obj: Record<string, unknown>, keys: string[]): unknown {
  for (const k of keys) {
    if (k in obj && obj[k] !== undefined && obj[k] !== null && obj[k] !== "") {
      return obj[k];
    }
  }
  return undefined;
}

export function parseProductsJsonText(rawText: string): {
  items: IncomingProductRow[];
  skippedCount: number;
  error: string | null;
} {
  let parsed: unknown;
  try {
    // Strip UTF-8 BOM if present (common in Windows Notepad / Excel exports)
    parsed = JSON.parse(rawText.replace(/^\uFEFF/, ""));
  } catch {
    return {
      items: [],
      skippedCount: 0,
      error: "ملف JSON غير صالح. تأكد من تنسيق الأقواس والفواصل داخل الملف.",
    };
  }

  let list: unknown[] | null = null;
  if (Array.isArray(parsed)) {
    list = parsed;
  } else if (parsed && typeof parsed === "object") {
    const record = parsed as Record<string, unknown>;
    const candidate =
      record.products ?? record.items ?? record.data ?? record["المنتجات"];
    if (Array.isArray(candidate)) {
      list = candidate;
    }
  }

  if (!list) {
    return {
      items: [],
      skippedCount: 0,
      error:
        "الملف لا يحتوي على قائمة منتجات صالحة. يجب أن يكون عبارة عن مصفوفة [...] أو كائن يحتوي على products.",
    };
  }

  const items: IncomingProductRow[] = [];
  let skippedCount = 0;

  for (const entry of list) {
    if (!entry || typeof entry !== "object") {
      skippedCount++;
      continue;
    }
    const obj = entry as Record<string, unknown>;
    const name = toText(
      pick(obj, ["name", "title", "product_name", "الاسم", "اسم المنتج", "الصنف"]),
    );
    if (!name) {
      skippedCount++;
      continue;
    }

    const barcodeText = toText(
      pick(obj, ["barcode", "sku", "code", "الباركود", "الكود"]),
    );
    const price = Math.max(
      0,
      toNumber(pick(obj, ["price", "sale_price", "السعر", "سعر البيع"]), 0),
    );
    const cost = Math.max(
      0,
      toNumber(
        pick(obj, ["cost", "cost_price", "buy_price", "التكلفة", "سعر الشراء"]),
        0,
      ),
    );
    const stock = Math.max(
      0,
      toNumber(
        pick(obj, ["stock", "quantity", "qty", "الكمية", "المخزون", "الرصيد"]),
        0,
      ),
    );
    const unit =
      toText(pick(obj, ["unit", "الوحدة"])) || "قطعة";
    const minStock = Math.max(
      0,
      toNumber(
        pick(obj, ["min_stock", "minStock", "reorder_level", "حد الطلب"]),
        5,
      ),
    );
    const categoryId = toText(pick(obj, ["category_id", "categoryId"])) || null;
    const categoryName =
      toText(pick(obj, ["category", "category_name", "categoryName", "التصنيف", "القسم"])) ||
      null;
    const rawActive = pick(obj, ["is_active", "active", "نشط"]);
    const isActive =
      typeof rawActive === "boolean"
        ? rawActive
        : rawActive === 0 || rawActive === "false"
          ? false
          : true;

    items.push({
      name,
      barcode: barcodeText || null,
      price,
      cost,
      stock,
      unit,
      min_stock: minStock,
      category_id: categoryId,
      category_name: categoryName,
      is_active: isActive,
    });
  }

  if (items.length === 0) {
    return {
      items: [],
      skippedCount,
      error: "لم يتم العثور على أي منتجات صالحة داخل الملف (يجب أن يحتوي كل منتج على حقل name أو الاسم).",
    };
  }

  return { items, skippedCount, error: null };
}

export function analyzeProductImport(
  incoming: IncomingProductRow[],
  existing: Product[],
  skippedCount = 0,
): ProductImportAnalysis {
  const byBarcode = new Map<string, Product>();
  const byName = new Map<string, Product>();

  for (const p of existing) {
    if (p.barcode && p.barcode.trim()) {
      byBarcode.set(normalizeKey(p.barcode), p);
    }
    byName.set(normalizeKey(p.name), p);
  }

  const newItems: IncomingProductRow[] = [];
  const matchedItems: MatchedImportPair[] = [];
  const seenInBatch = new Map<string, IncomingProductRow>();

  for (const row of incoming) {
    const barcodeKey = row.barcode ? normalizeKey(row.barcode) : "";
    const nameKey = normalizeKey(row.name);
    const existingMatch =
      (barcodeKey ? byBarcode.get(barcodeKey) : undefined) ?? byName.get(nameKey);

    if (existingMatch) {
      // If the same file lists the same product twice, accumulate into its pair
      const existingPair = matchedItems.find((m) => m.existing.id === existingMatch.id);
      if (existingPair) {
        existingPair.incoming = {
          ...existingPair.incoming,
          stock: existingPair.incoming.stock + row.stock,
          price: row.price > 0 ? row.price : existingPair.incoming.price,
          cost: row.cost > 0 ? row.cost : existingPair.incoming.cost,
        };
        existingPair.combinedStock = existingPair.existing.stock + existingPair.incoming.stock;
      } else {
        matchedItems.push({
          incoming: row,
          existing: existingMatch,
          combinedStock: existingMatch.stock + row.stock,
        });
      }
      continue;
    }

    // Deduplicate new items within the same uploaded JSON file
    const batchKey = barcodeKey || nameKey;
    const prevNew = seenInBatch.get(batchKey);
    if (prevNew) {
      prevNew.stock += row.stock;
      if (row.price > 0) prevNew.price = row.price;
      if (row.cost > 0) prevNew.cost = row.cost;
    } else {
      const clone = { ...row };
      seenInBatch.set(batchKey, clone);
      newItems.push(clone);
    }
  }

  return {
    totalParsed: incoming.length,
    skippedCount,
    newItems,
    matchedItems,
    allIncoming: [...newItems, ...matchedItems.map((m) => m.incoming)],
  };
}

function resolveCategoryId(
  row: IncomingProductRow,
  categories: Category[],
  categoryMap: Map<string, string>,
  createCategory: (name: string) => Category,
): string | null {
  if (row.category_id && categories.some((c) => c.id === row.category_id)) {
    return row.category_id;
  }
  if (row.category_name) {
    const key = normalizeKey(row.category_name);
    const cached = categoryMap.get(key);
    if (cached) return cached;
    const created = createCategory(row.category_name.trim());
    categoryMap.set(key, created.id);
    return created.id;
  }
  return null;
}

export function applyProductImport(
  mode: "merge" | "replace",
  analysis: ProductImportAnalysis,
  existingProducts: Product[],
  categories: Category[],
  createCategory: (name: string) => Category,
): {
  nextProducts: Product[];
  addedCount: number;
  mergedCount: number;
  createdCategoriesCount: number;
} {
  const categoryMap = new Map<string, string>();
  for (const c of categories) {
    categoryMap.set(normalizeKey(c.name), c.id);
  }
  let createdCategoriesCount = 0;
  const trackedCreateCategory = (name: string) => {
    createdCategoriesCount++;
    return createCategory(name);
  };

  const now = Date.now();

  if (mode === "replace") {
    const nextProducts: Product[] = analysis.allIncoming.map((row, idx) => ({
      id: `prod-imp-${now}-${idx}`,
      name: row.name,
      barcode: row.barcode,
      category_id: resolveCategoryId(row, categories, categoryMap, trackedCreateCategory),
      price: row.price,
      cost: row.cost,
      unit: row.unit,
      min_stock: row.min_stock,
      stock: row.stock,
      is_active: row.is_active,
    }));
    return {
      nextProducts,
      addedCount: nextProducts.length,
      mergedCount: 0,
      createdCategoriesCount,
    };
  }

  // mode === "merge": sum stock on matched products, keep untouched products, prepend new products
  const matchById = new Map<string, MatchedImportPair>();
  for (const pair of analysis.matchedItems) {
    matchById.set(pair.existing.id, pair);
  }

  const updatedExisting: Product[] = existingProducts.map((p) => {
    const pair = matchById.get(p.id);
    if (!pair) return p;
    const nextCat =
      pair.incoming.category_id || pair.incoming.category_name
        ? resolveCategoryId(pair.incoming, categories, categoryMap, trackedCreateCategory) ??
          p.category_id
        : p.category_id;
    return {
      ...p,
      stock: pair.combinedStock,
      price: pair.incoming.price > 0 ? pair.incoming.price : p.price,
      cost: pair.incoming.cost > 0 ? pair.incoming.cost : p.cost,
      barcode: pair.incoming.barcode ?? p.barcode,
      unit: pair.incoming.unit || p.unit,
      category_id: nextCat,
    };
  });

  const createdNew: Product[] = analysis.newItems.map((row, idx) => ({
    id: `prod-imp-${now}-${idx}`,
    name: row.name,
    barcode: row.barcode,
    category_id: resolveCategoryId(row, categories, categoryMap, trackedCreateCategory),
    price: row.price,
    cost: row.cost,
    unit: row.unit,
    min_stock: row.min_stock,
    stock: row.stock,
    is_active: row.is_active,
  }));

  return {
    nextProducts: [...createdNew, ...updatedExisting],
    addedCount: createdNew.length,
    mergedCount: analysis.matchedItems.length,
    createdCategoriesCount,
  };
}
