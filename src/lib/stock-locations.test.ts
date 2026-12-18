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

  it("sets distinct Display and Warehouse stock and transfers between them", () => {
    setProductStockSplit(coffee.id, { displayStock: 5, warehouseStock: 10 });
    const split = getProductStockSplit(coffee);
    expect(split).toEqual({ displayStock: 5, warehouseStock: 10, totalStock: 15 });

    const transferRes = transferWarehouseToDisplay(coffee, 3);
    expect(transferRes.transferred).toBe(3);
    expect(transferRes.split).toEqual({ displayStock: 8, warehouseStock: 7, totalStock: 15 });
  });

  it("flags needs_transfer when requested exceeds Display but fits Warehouse + Display", () => {
    setProductStockSplit(coffee.id, { displayStock: 5, warehouseStock: 10 });
    const { lines } = addToCart([], coffee, 7, { allowBackorder: true });

    const check = validateCartStockLocations(lines, [coffee]);
    expect(check.ok).toBe(false);
    expect(check.issues[0]?.issueType).toBe("needs_transfer");
    expect(check.issues[0]?.shortFromDisplay).toBe(2);

    // Transfer 2 from warehouse -> display, then validation passes
    transferWarehouseToDisplay(coffee, 2);
    expect(validateCartStockLocations(lines, [coffee]).ok).toBe(true);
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
    // The refreshed product query reflects the total-stock increase from the supply.
    const suppliedProduct = { ...emptyProd, stock: 2 };
    expect(validateCartStockLocations(r.lines, [suppliedProduct]).ok).toBe(true);
  });

  it("deducts Display stock after completing a sale", () => {
    setProductStockSplit(coffee.id, { displayStock: 5, warehouseStock: 10 });
    const { lines } = addToCart([], coffee, 4, { allowBackorder: true });
    deductDisplayStockAfterSale(lines, [coffee]);
    // The sale has reduced total product stock from 15 to 11 in the refreshed catalogue.
    const soldProduct = { ...coffee, stock: 11 };
    expect(getProductStockSplit(soldProduct)).toEqual({
      displayStock: 1,
      warehouseStock: 10,
      totalStock: 11,
    });
  });
});
