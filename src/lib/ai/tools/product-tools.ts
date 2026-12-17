import { z } from "zod";
import { defineAiTool } from "@/lib/ai/tool-registry";
import { movementsQuery, productsQuery, type Product } from "@/lib/catalog";
import { hasRolePermission } from "@/lib/permissions";
import { getEffectiveProductPrice } from "@/lib/product-discounts";
import { financialReportQuery, getPeriodRange } from "@/lib/reports-data";
import { stockStatus, stockStatusLabel } from "@/lib/stock";

async function loadProducts(
  ctx: unknown,
  qc: { ensureQueryData: (opts: typeof productsQuery) => Promise<Product[]> },
) {
  void ctx;
  return qc.ensureQueryData(productsQuery);
}

function sanitizeProductView(p: Product, canSeeCost: boolean) {
  const effective = getEffectiveProductPrice(p);
  const status = stockStatus(p.stock, p.min_stock);
  return {
    id: p.id,
    name: p.name,
    barcode: p.barcode,
    unit: p.unit,
    price: effective.effectivePrice,
    originalPrice: effective.originalPrice,
    hasDiscount: effective.hasDiscount,
    stock: p.stock,
    minStock: p.min_stock,
    stockStatus: status,
    stockStatusLabel: stockStatusLabel[status],
    isActive: p.is_active,
    ...(canSeeCost ? { cost: p.cost } : {}),
  };
}

export const searchProductsTool = defineAiTool({
  name: "searchProducts",
  description: "البحث عن المنتجات بالاسم أو الباركود أو السعر الأقصى أو حالة التوفر في المخزون",
  category: "products",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({
    query: z.string().optional(),
    maxPrice: z.number().nonnegative().optional(),
    minPrice: z.number().nonnegative().optional(),
    onlyAvailable: z.boolean().optional(),
    productIds: z.array(z.string()).optional(),
    limit: z.number().int().min(1).max(50).optional(),
  }),
  execute: async (input, ctx) => {
    const products = await loadProducts(null, ctx.queryClient);
    const canSeeCost = hasRolePermission(ctx.appContext.staff?.roles ?? [], "manage_products");
    const q = input.query?.trim().toLowerCase() ?? "";

    const matched = products.filter((p) => {
      if (input.productIds?.length && !input.productIds.includes(p.id)) return false;
      if (q && !p.name.toLowerCase().includes(q) && !(p.barcode ?? "").toLowerCase().includes(q)) {
        return false;
      }
      const effPrice = getEffectiveProductPrice(p).effectivePrice;
      if (input.maxPrice !== undefined && effPrice > input.maxPrice) return false;
      if (input.minPrice !== undefined && effPrice < input.minPrice) return false;
      if (input.onlyAvailable && (!p.is_active || p.stock <= 0)) return false;
      return true;
    });

    const limit = input.limit ?? 20;
    return {
      ok: true,
      data: {
        totalMatched: matched.length,
        items: matched.slice(0, limit).map((p) => sanitizeProductView(p, canSeeCost)),
      },
    };
  },
});

export const getProductDetailsTool = defineAiTool({
  name: "getProductDetails",
  description: "جلب التفاصيل الكاملة لمنتج محدد بالمعرف أو الاسم أو الباركود",
  category: "products",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({
    productId: z.string().optional(),
    query: z.string().optional(),
  }),
  execute: async (input, ctx) => {
    const products = await loadProducts(null, ctx.queryClient);
    const targetId = input.productId ?? ctx.appContext.activeSlice?.selectedProductId ?? undefined;
    const q = input.query?.trim().toLowerCase();

    const found = products.find(
      (p) =>
        (targetId && p.id === targetId) ||
        (q && (p.name.toLowerCase().includes(q) || (p.barcode ?? "").toLowerCase() === q)),
    );

    if (!found) {
      return { ok: false, error: "لم يتم العثور على المنتج المطلوب." };
    }

    const canSeeCost = hasRolePermission(ctx.appContext.staff?.roles ?? [], "manage_products");
    return { ok: true, data: sanitizeProductView(found, canSeeCost) };
  },
});

export const getProductPriceTool = defineAiTool({
  name: "getProductPrice",
  description: "استرجاع سعر البيع الفعلي (والخصم إن وجد) لمنتج محدد",
  category: "products",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({
    productId: z.string().optional(),
    query: z.string().optional(),
  }),
  execute: async (input, ctx) => {
    const products = await loadProducts(null, ctx.queryClient);
    const targetId = input.productId ?? ctx.appContext.activeSlice?.selectedProductId ?? undefined;
    const q = input.query?.trim().toLowerCase();

    const found = products.find(
      (p) =>
        (targetId && p.id === targetId) ||
        (q && (p.name.toLowerCase().includes(q) || (p.barcode ?? "").toLowerCase() === q)),
    );
    if (!found) return { ok: false, error: "لم يتم العثور على المنتج." };

    const eff = getEffectiveProductPrice(found);
    return {
      ok: true,
      data: {
        id: found.id,
        name: found.name,
        unit: found.unit,
        price: eff.effectivePrice,
        originalPrice: eff.originalPrice,
        hasDiscount: eff.hasDiscount,
      },
    };
  },
});

export const getStockLevelTool = defineAiTool({
  name: "getStockLevel",
  description: "فحص رصيد المخزون الحالي وحالته لمنتج محدد",
  category: "products",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({
    productId: z.string().optional(),
    query: z.string().optional(),
  }),
  execute: async (input, ctx) => {
    const products = await loadProducts(null, ctx.queryClient);
    const targetId = input.productId ?? ctx.appContext.activeSlice?.selectedProductId ?? undefined;
    const q = input.query?.trim().toLowerCase();

    const found = products.find(
      (p) =>
        (targetId && p.id === targetId) ||
        (q && (p.name.toLowerCase().includes(q) || (p.barcode ?? "").toLowerCase() === q)),
    );
    if (!found) return { ok: false, error: "لم يتم العثور على المنتج." };

    const status = stockStatus(found.stock, found.min_stock);
    return {
      ok: true,
      data: {
        id: found.id,
        name: found.name,
        stock: found.stock,
        minStock: found.min_stock,
        unit: found.unit,
        status,
        statusLabel: stockStatusLabel[status],
      },
    };
  },
});

export const getStockMovementsTool = defineAiTool({
  name: "getStockMovements",
  description: "استرجاع أحدث حركات المخزون (إدخال / صرف / تسوية)",
  category: "products",
  executionMode: "local",
  requiredPermission: "manage_inventory",
  requiresConfirmation: false,
  inputSchema: z.object({
    productId: z.string().optional(),
    limit: z.number().int().min(1).max(50).optional(),
  }),
  execute: async (input, ctx) => {
    const movements = await ctx.queryClient.ensureQueryData(movementsQuery);
    const filtered = input.productId
      ? movements.filter((m) => m.product_id === input.productId)
      : movements;
    return {
      ok: true,
      data: {
        total: filtered.length,
        items: filtered.slice(0, input.limit ?? 20),
      },
    };
  },
});

export const getLowStockProductsTool = defineAiTool({
  name: "getLowStockProducts",
  description: "جلب قائمة المنتجات المنخفضة أو النافدة في المخزون",
  category: "products",
  executionMode: "local",
  requiresConfirmation: false,
  inputSchema: z.object({
    includeInactive: z.boolean().optional(),
    limit: z.number().int().min(1).max(50).optional(),
  }),
  execute: async (input, ctx) => {
    const products = await loadProducts(null, ctx.queryClient);
    const low = products
      .filter((p) => (input.includeInactive ? true : p.is_active) && p.stock <= p.min_stock)
      .sort((a, b) => a.stock - b.stock);

    return {
      ok: true,
      data: {
        totalLowStock: low.length,
        items: low.slice(0, input.limit ?? 20).map((p) => ({
          id: p.id,
          name: p.name,
          stock: p.stock,
          minStock: p.min_stock,
          unit: p.unit,
          status: stockStatus(p.stock, p.min_stock),
        })),
      },
    };
  },
});

export const getBestSellingProductsTool = defineAiTool({
  name: "getBestSellingProducts",
  description: "جلب المنتجات الأكثر مبيعاً خلال فترة محددة",
  category: "products",
  executionMode: "local",
  requiredPermission: "view_reports",
  requiresConfirmation: false,
  inputSchema: z.object({
    period: z.enum(["today", "7d", "30d", "month"]).optional(),
    limit: z.number().int().min(1).max(30).optional(),
  }),
  execute: async (input, ctx) => {
    const range = getPeriodRange(input.period ?? "30d");
    const report = await ctx.queryClient.ensureQueryData(financialReportQuery(range));
    const items = report.topProducts.slice(0, input.limit ?? 10);
    return {
      ok: true,
      data: {
        period: input.period ?? "30d",
        range,
        items,
      },
    };
  },
});

export const PRODUCT_TOOLS = [
  searchProductsTool,
  getProductDetailsTool,
  getProductPriceTool,
  getStockLevelTool,
  getStockMovementsTool,
  getLowStockProductsTool,
  getBestSellingProductsTool,
];
