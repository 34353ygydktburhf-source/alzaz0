import { describe, expect, it } from "vitest";

import { validateShiftOpeningBalances } from "./pos-data";

describe("shift opening balance validation", () => {
  it("allows all opening balances in local mode", () => {
    expect(() => validateShiftOpeningBalances(500, 250, 100, true)).not.toThrow();
  });

  it("allows a cash-only opening balance in cloud mode", () => {
    expect(() => validateShiftOpeningBalances(500, 0, 0, false)).not.toThrow();
  });

  it("rejects wallet opening balance in cloud mode instead of dropping it", () => {
    expect(() => validateShiftOpeningBalances(500, 250, 0, false)).toThrow(
      "يدعم عهدة الدرج النقدية فقط",
    );
  });

  it("rejects machine opening balance in cloud mode instead of dropping it", () => {
    expect(() => validateShiftOpeningBalances(500, 0, 100, false)).toThrow(
      "يدعم عهدة الدرج النقدية فقط",
    );
  });

  it("rejects negative and non-finite balances in every mode", () => {
    expect(() => validateShiftOpeningBalances(-1, 0, 0, true)).toThrow();
    expect(() => validateShiftOpeningBalances(1, Number.NaN, 0, true)).toThrow();
    expect(() => validateShiftOpeningBalances(1, 0, Number.POSITIVE_INFINITY, false)).toThrow();
  });
});
