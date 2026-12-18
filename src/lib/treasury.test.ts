import { describe, expect, it } from "vitest";

import {
  calcTierFee,
  DEFAULT_WALLET_TIERS,
  validateCommissionTiers,
} from "./treasury";

describe("commission tiers", () => {
  it("accepts the default contiguous wallet ranges", () => {
    expect(validateCommissionTiers(DEFAULT_WALLET_TIERS)).toBeNull();
  });

  it("rejects overlapping ranges", () => {
    expect(
      validateCommissionTiers([
        { id: "a", minAmount: 1, maxAmount: 500, fee: 5 },
        { id: "b", minAmount: 450, maxAmount: 1000, fee: 10 },
      ]),
    ).toContain("تداخل");
  });

  it("rejects uncovered whole-pound amounts", () => {
    expect(
      validateCommissionTiers([
        { id: "a", minAmount: 1, maxAmount: 500, fee: 5 },
        { id: "b", minAmount: 502, maxAmount: 1000, fee: 10 },
      ]),
    ).toContain("بلا شريحة");
  });

  it("rejects invalid bounds and fees", () => {
    expect(
      validateCommissionTiers([
        { id: "a", minAmount: 1.5, maxAmount: 500, fee: 5 },
      ]),
    ).toContain("أرقام صحيحة");

    expect(
      validateCommissionTiers([
        { id: "a", minAmount: 1, maxAmount: 500, fee: -1 },
      ]),
    ).toContain("أرقام صحيحة");
  });

  it("keeps valid tier fee calculations unchanged", () => {
    expect(calcTierFee(500, DEFAULT_WALLET_TIERS)).toBe(5);
    expect(calcTierFee(501, DEFAULT_WALLET_TIERS)).toBe(10);
  });
});
