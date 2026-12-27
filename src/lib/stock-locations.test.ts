import { beforeEach, describe, expect, it } from "vitest";
import { addToCart, reconcileCart, type SellableProduct } from "@/lib/pos";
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
  });

  it("fails closed when stock-location JSON is corrupted", () => {
    localStorage.setItem("liv:stock-locations-v1", "{not-json");
    expect(() => getProductStockSplit(coffee)).toThrow("بيانات توزيع المخزون تالفة");
  });

  it("fails closed when a stock split contains a negative quantity", () => {
    localStorage.setItem("liv:stock-locations-v1", JSON.stringify({
      "p-coffee": { displayStock: -1, warehouseStock: 4 },
    }));
    expect(() => getProductStockSplit(coffee)).toThrow("غير صالحة");
  });

  it("sets distinct Display and Warehouse stock and transfers between them", () => {
    setProductStockSplit(coffee.id, { displayStock: 5, warehouseStock: 10 });
    const split = getProductStockSplit(coffee);
    expect(split).toEqual({ displayStock: 5, warehouseStock: 10, totalStock: 15 });

    const transferRes = transferWarehouseToDisplay(coffee, 3);
    expect(transferRes.transferred).toBe(3);
    expect(transferRes.split).toEqual({ displayStock: 8, warehouseStock: 7, totalStock: 15 });
  });

  it("allows checkout when requested exceeds Display but fits total stock (Display + Warehouse)", () => {
    setProductStockSplit(coffee.id, { displayStock: 5, warehouseStock: 10 });
    const { lines } = addToCart([], coffee, 7, { allowBackorder: true });

    const check = validateCartStockLocations(lines, [coffee]);
    expect(check.ok).toBe(true);
    expect(check.issues).toHaveLength(0);
  });

  it("flags needs_supply when requested exceeds both Display and Warehouse (or product is out of stock)", () => {
    const emptyProd: SellableProduct = { ...coffee, id: "p-empty", stock: 0 };
    setProductStockSplit(emptyProd.id, { displayStock: 0, warehouseStock: 0 });

    const r = addToCart([], emptyProd, 2, { allowBackorder: true });
    expect(r.ok).toBe(true);
    expect(reconcileCart(r.lines, [emptyProd], { allowBackorder: true })).toHaveLength(1);

    const check = validateCartStockLocations(r.lines, [emptyProd]);
    expect(check.ok).toBe(false);
    expect(check.issues[0]?.issueType).toBe("needs_supply");
    expect(check.issues[0]?.shortFromTotal).toBe(2);

    // Add external supply directly to display, then validation passes
    addExternalSupply(emptyProd, 2, "display");
    expect(validateCartStockLocations(r.lines, [emptyProd]).ok).toBe(true);
  });

  it("deducts Display stock after completing a sale", () => {
    setProductStockSplit(coffee.id, { displayStock: 5, warehouseStock: 10 });
    const { lines } = addToCart([], coffee, 4, { allowBackorder: true });
    deductDisplayStockAfterSale(lines, [coffee]);
    expect(getProductStockSplit(coffee)).toEqual({
      displayStock: 1,
      warehouseStock: 10,
      totalStock: 11,
    });
  });

  it("keeps a sale-adjusted split while the product query still contains the old total", () => {
    setProductStockSplit(coffee.id, { displayStock: 5, warehouseStock: 10 });
    const { lines } = addToCart([], coffee, 4, { allowBackorder: true });

    deductDisplayStockAfterSale(lines, [coffee]);

    expect(getProductStockSplit(coffee)).toEqual({
      displayStock: 1,
      warehouseStock: 10,
      totalStock: 11,
    });

    // After React Query refreshes from the updated product record, the marker clears.
    const refreshed = { ...coffee, stock: 11 };
    expect(getProductStockSplit(refreshed)).toEqual({
      displayStock: 1,
      warehouseStock: 10,
      totalStock: 11,
    });
    expect(getProductStockSplit(refreshed)).toEqual({
      displayStock: 1,
      warehouseStock: 10,
      totalStock: 11,
    });
  });
});
