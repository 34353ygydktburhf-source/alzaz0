import { describe, expect, it } from "vitest";

import { collectReturnedQuantitiesByPeriod } from "./period-returns";

const invoice = {
  items: [
    { id: "item-a", product_name: "قهوة", quantity: 3 },
    { id: "item-b", product_name: "شاي", quantity: 2 },
  ],
  returns: [
    {
      created_at: "2026-12-01T10:00:00.000Z",
      items: [{ sale_item_id: "item-a", product_name: "قهوة", quantity: 1 }],
    },
    {
      created_at: "2026-12-12T10:00:00.000Z",
      items: [{ sale_item_id: "item-a", product_name: "قهوة", quantity: 1 }],
    },
  ],
};

describe("period-aware returned quantities", () => {
  it("attributes returns only to the period in which the return occurred", () => {
    const earlier = collectReturnedQuantitiesByPeriod(
      [invoice],
      "2026-11-01T00:00:00.000Z",
      "2026-12-01T00:00:00.000Z",
    );
    const later = collectReturnedQuantitiesByPeriod(
      [invoice],
      "2026-12-01T00:00:00.000Z",
      "2027-01-01T00:00:00.000Z",
    );

    expect(earlier.size).toBe(0);
    expect(later.get("item-a")).toBe(2);
  });

  it("maps an old return without sale_item_id only when product name is unique", () => {
    const unique = {
      items: [{ id: "unique-item", product_name: "حليب", quantity: 4 }],
      returns: [
        {
          created_at: "2026-12-10T10:00:00.000Z",
          items: [{ product_name: "حليب", quantity: 2 }],
        },
      ],
    };
    const ambiguous = {
      items: [
        { id: "duplicate-a", product_name: "مياه", quantity: 2 },
        { id: "duplicate-b", product_name: "مياه", quantity: 3 },
      ],
      returns: [
        {
          created_at: "2026-12-10T10:00:00.000Z",
          items: [{ product_name: "مياه", quantity: 1 }],
        },
      ],
    };

    expect(
      collectReturnedQuantitiesByPeriod(
        [unique],
        "2026-12-01T00:00:00.000Z",
        "2027-01-01T00:00:00.000Z",
      ).get("unique-item"),
    ).toBe(2);
    expect(
      collectReturnedQuantitiesByPeriod(
        [ambiguous],
        "2026-12-01T00:00:00.000Z",
        "2027-01-01T00:00:00.000Z",
      ).size,
    ).toBe(0);
  });

  it("caps returned quantity at the quantity originally sold", () => {
    const overReturned = {
      items: [{ id: "item-c", product_name: "سكر", quantity: 2 }],
      returns: [
        {
          created_at: "2026-12-10T10:00:00.000Z",
          items: [
            { sale_item_id: "item-c", product_name: "سكر", quantity: 2 },
            { sale_item_id: "item-c", product_name: "سكر", quantity: 2 },
          ],
        },
      ],
    };

    expect(
      collectReturnedQuantitiesByPeriod(
        [overReturned],
        "2026-12-01T00:00:00.000Z",
        "2027-01-01T00:00:00.000Z",
      ).get("item-c"),
    ).toBe(2);
  });

  it("ignores non-finite and non-positive quantities", () => {
    const invalid = {
      items: [{ id: "item-d", product_name: "أرز", quantity: 5 }],
      returns: [
        {
          created_at: "2026-12-10T10:00:00.000Z",
          items: [
            { sale_item_id: "item-d", product_name: "أرز", quantity: Number.NaN },
            { sale_item_id: "item-d", product_name: "أرز", quantity: -1 },
          ],
        },
      ],
    };

    expect(
      collectReturnedQuantitiesByPeriod(
        [invalid],
        "2026-12-01T00:00:00.000Z",
        "2027-01-01T00:00:00.000Z",
      ).size,
    ).toBe(0);
  });
});
