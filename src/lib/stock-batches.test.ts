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
