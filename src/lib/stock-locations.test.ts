import { beforeEach, describe, expect, it } from "vitest";
import { addToCart, reconcileCart, type SellableProduct } from "@/lib/pos";
import { loginAsMockRole } from "@/lib/mock-auth";
import { addMockProduct, getMockProducts } from "@/lib/mock-data";
import {
  addExternalSupply,
  deductDisplayStockAfterSale,
  getProductStockSplit,
  setProductStockSplit,
  transferWarehouseToDisplay,
  validateCartStockLocations,
} from "@/lib/stock-locations";

const coffee: SellableProduct = {
  id: "p-coffee",
  name: "قهوة تركي",
  barcode: "1001",
  unit: "علبة",
  price: 100,
  stock: 15,
  is_active: true,
};

describe("Dual-Stock (Display vs Warehouse) & Backorder Rules", () => {
  beforeEach(() => {
    localStorage.clear();
    loginAsMockRole("admin", "مالك الاختبار", "owner@test.local");
  });

  function makeCoffee(stock = 15) {
    return addMockProduct({
      name: "قهوة تركي",
      barcode: "1001",
      category_id: null,
      price: 100,
      cost: 90,
      unit: "علبة",
      min_stock: 0,
      stock,
    });
  }

  it("sets distinct Display and Warehouse stock and transfers between them", () => {
    const product = makeCoffee();
    setProductStockSplit(product.id, { displayStock: 5, warehouseStock: 10 });
    const split = getProductStockSplit(getMockProducts().find((item) => item.id === product.id)!);
    expect(split).toEqual({ displayStock: 5, warehouseStock: 10, totalStock: 15 });

    const transferRes = transferWarehouseToDisplay(
      getMockProducts().find((item) => item.id === product.id)!,
      3,
    );
    expect(transferRes.transferred).toBe(3);
    expect(transferRes.split).toEqual({ displayStock: 8, warehouseStock: 7, totalStock: 15 });
  });

  it("allows checkout when the requested quantity is covered by Display plus Warehouse stock", () => {
    const product = makeCoffee();
    setProductStockSplit(product.id, { displayStock: 5, warehouseStock: 10 });
    const current = getMockProducts().find((item) => item.id === product.id)!;
    const { lines } = addToCart([], current, 7, { allowBackorder: true });

    const check = validateCartStockLocations(lines, [current]);
    expect(check.ok).toBe(true);
    expect(check.issues).toHaveLength(0);
  });

  it("flags needs_supply when requested exceeds both Display and Warehouse (or product is out of stock)", () => {
    const emptyProd = makeCoffee(0);
    setProductStockSplit(emptyProd.id, { displayStock: 0, warehouseStock: 0 });
    const currentEmptyProduct = getMockProducts().find((item) => item.id === emptyProd.id)!;

    const r = addToCart([], currentEmptyProduct, 2, { allowBackorder: true });
    expect(r.ok).toBe(true);
    expect(reconcileCart(r.lines, [currentEmptyProduct], { allowBackorder: true })).toHaveLength(1);

    const check = validateCartStockLocations(r.lines, [currentEmptyProduct]);
    expect(check.ok).toBe(false);
    expect(check.issues[0]?.issueType).toBe("needs_supply");
    expect(check.issues[0]?.shortFromTotal).toBe(2);

    // Add external supply directly to display, then validation passes
    addExternalSupply(currentEmptyProduct, 2, "display");
    const suppliedProduct = getMockProducts().find((item) => item.id === emptyProd.id)!;
    expect(validateCartStockLocations(r.lines, [suppliedProduct]).ok).toBe(true);
  });

  it("deducts Display stock after completing a sale", () => {
    const product = makeCoffee();
    setProductStockSplit(product.id, { displayStock: 5, warehouseStock: 10 });
    const current = getMockProducts().find((item) => item.id === product.id)!;
    const { lines } = addToCart([], current, 4, { allowBackorder: true });
    deductDisplayStockAfterSale(lines, [current]);
    const updated = getMockProducts().find((item) => item.id === product.id)!;
    expect(getProductStockSplit(updated)).toEqual({
      displayStock: 1,
      warehouseStock: 10,
      totalStock: 11,
    });
  });
});
