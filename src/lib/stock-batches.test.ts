import { beforeEach, describe, expect, it } from "vitest";

import {
  addStockBatch,
  deductBatchesAfterSale,
  deleteStockBatch,
  getAllStockBatches,
  restoreBatchQuantity,
} from "./stock-batches";

describe("stock batch history", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("fails closed on corrupted batch storage instead of returning an empty batch list", () => {
    localStorage.setItem("liv:stock-batches-v1", "{not-json");
    expect(() => getAllStockBatches()).toThrow("بيانات دفعات المخزون تالفة");
  });

  it("fails closed when a batch record has invalid numeric data", () => {
    localStorage.setItem("liv:stock-batches-v1", JSON.stringify([{
      id: "b1",
      productId: "p-1",
      label: "Lot",
      quantity: -5,
      sellPrice: 12,
      costPrice: 7,
      createdAt: "2026-01-01",
    }]));
    expect(() => getAllStockBatches()).toThrow("سجل دفعة مخزون غير صالح");
  });

  it("keeps sold-out batches as historical records", () => {
    const batch = addStockBatch({ productId: "p-1", quantity: 3, sellPrice: 12, costPrice: 7, label: "Lot A" });
    deductBatchesAfterSale([{ productId: "p-1", quantity: 3, batchId: batch.id }]);
    expect(getAllStockBatches()).toContainEqual({ ...batch, quantity: 0 });
  });

  it("recreates a missing historical batch from invoice snapshot values", () => {
    const batch = addStockBatch({ productId: "p-1", quantity: 3, sellPrice: 12, costPrice: 7, label: "Lot A" });
    deleteStockBatch(batch.id);
    restoreBatchQuantity("p-1", 1.5, batch.id, {
      label: "Returned from old invoice",
      sellPrice: 12,
      costPrice: 7,
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    expect(getAllStockBatches()).toContainEqual({
      id: batch.id,
      productId: "p-1",
      label: "Returned from old invoice",
      quantity: 1.5,
      sellPrice: 12,
      costPrice: 7,
      createdAt: "2026-01-01T00:00:00.000Z",
    });
  });
});
