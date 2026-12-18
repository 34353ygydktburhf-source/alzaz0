import { describe, expect, it } from "vitest";

import { validateTreasuryEvent } from "./treasury";

const balances = { cash: 100, wallet: 60, machine: 250 };

describe("treasury balance validation", () => {
  it("requires enough cash before withdrawing from the wallet", () => {
    expect(
      validateTreasuryEvent(
        { kind: "wallet_withdraw", source: "wallet", amount: 101, fee: 5 },
        balances,
      ),
    ).toContain("الدرج النقدي");
    expect(
      validateTreasuryEvent(
        { kind: "wallet_withdraw", source: "wallet", amount: 100, fee: 5 },
        balances,
      ),
    ).toBeNull();
  });

  it("requires enough wallet funds before sending a wallet transfer", () => {
    expect(
      validateTreasuryEvent(
        { kind: "wallet_deposit", source: "wallet", amount: 60.01, fee: 2 },
        balances,
      ),
    ).toContain("المحفظة الإلكترونية");
    expect(
      validateTreasuryEvent(
        { kind: "wallet_deposit", source: "wallet", amount: 60, fee: 2 },
        balances,
      ),
    ).toBeNull();
  });

  it("blocks machine transactions that exceed the current machine balance", () => {
    expect(
      validateTreasuryEvent(
        { kind: "machine_tx", source: "machine", amount: 250.01, fee: 2 },
        balances,
      ),
    ).toContain("رصيد المكنة");
    expect(
      validateTreasuryEvent(
        { kind: "machine_tx", source: "machine", amount: 250, fee: 2 },
        balances,
      ),
    ).toBeNull();
  });

  it("allows external machine funding without deducting the cash drawer", () => {
    expect(
      validateTreasuryEvent(
        { kind: "deposit", source: "machine", amount: 500, fee: 0 },
        { cash: 0, wallet: 0, machine: 0 },
      ),
    ).toBeNull();
  });

  it("requires cash in the drawer before transferring it to the machine", () => {
    expect(
      validateTreasuryEvent(
        { kind: "fund_machine", source: "cash", amount: 100.01, fee: 0 },
        balances,
      ),
    ).toContain("الدرج النقدي");
    expect(
      validateTreasuryEvent(
        { kind: "fund_machine", source: "cash", amount: 100, fee: 0 },
        balances,
      ),
    ).toBeNull();
  });

  it("rejects invalid amounts and fees", () => {
    expect(
      validateTreasuryEvent(
        { kind: "expense", source: "cash", amount: 0, fee: 0 },
        balances,
      ),
    ).toContain("أكبر من صفر");
    expect(
      validateTreasuryEvent(
        { kind: "expense", source: "cash", amount: 5, fee: -1 },
        balances,
      ),
    ).toContain("عمولة");
  });
});
