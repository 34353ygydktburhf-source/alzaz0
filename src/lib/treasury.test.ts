import { beforeEach, describe, expect, it } from "vitest";

import { getMockExpenses } from "./mock-data";

import {
  addTreasuryEvent,
  addTreasuryEventDurable,
  computeShiftTreasurySummary,
  DEFAULT_MACHINE_TIERS,
  DEFAULT_WALLET_TIERS,
  getMachineTiers,
  getTreasuryEvents,
  getWalletTiers,
  validateTreasuryEvent,
  voidTreasuryEvent,
  voidTreasuryEventAndExpenseDurable,
  validateCommissionTiers,
} from "./treasury";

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

describe("legacy commission tier recovery", () => {
  beforeEach(() => localStorage.clear());

  it("falls back to safe defaults when stored machine or wallet bands contain gaps", () => {
    const invalid = [
      { id: "one", minAmount: 1, maxAmount: 100, fee: 2 },
      { id: "two", minAmount: 102, maxAmount: 300, fee: 5 },
    ];
    localStorage.setItem("liv:machine-commission-tiers-v1", JSON.stringify(invalid));
    localStorage.setItem("liv:wallet-commission-tiers-v1", JSON.stringify(invalid));

    expect(getMachineTiers()).toEqual(DEFAULT_MACHINE_TIERS);
    expect(getWalletTiers()).toEqual(DEFAULT_WALLET_TIERS);
  });
});

describe("commission tier validation", () => {
  it("accepts the default contiguous machine commission bands", () => {
    expect(validateCommissionTiers([
      { id: "a", minAmount: 1, maxAmount: 100, fee: 2 },
      { id: "b", minAmount: 101, maxAmount: 300, fee: 5 },
    ])).toBeNull();
  });

  it("rejects gaps, overlaps, invalid bounds and negative commissions", () => {
    expect(validateCommissionTiers([
      { id: "a", minAmount: 1, maxAmount: 100, fee: 2 },
      { id: "b", minAmount: 102, maxAmount: 300, fee: 5 },
    ])).toContain("فجوة");
    expect(validateCommissionTiers([
      { id: "a", minAmount: 1, maxAmount: 100, fee: 2 },
      { id: "b", minAmount: 100, maxAmount: 300, fee: 5 },
    ])).toContain("فجوة");
    expect(validateCommissionTiers([
      { id: "a", minAmount: 0, maxAmount: 100, fee: 2 },
    ])).toContain("أرقامًا صحيحة");
    expect(validateCommissionTiers([
      { id: "a", minAmount: 1, maxAmount: 100, fee: -1 },
    ])).toContain("أرقامًا صحيحة");
  });
});

describe("durable treasury operation wrappers", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("commits a treasury event and its expense mirror together", async () => {
    const event = await addTreasuryEventDurable(
      {
        shiftId: "shift-durable",
        kind: "expense",
        source: "cash",
        amount: 12,
        fee: 0,
        note: "شراء مستلزمات اختبار",
      },
      {
        kind: "expense",
        category: "supplies",
        title: "شراء مستلزمات اختبار",
        amount: 12,
        method: "cash",
        note: "[الدرج النقدي (كاش)]",
        created_by: "المالك",
      },
    );

    expect(getTreasuryEvents()).toContainEqual(expect.objectContaining({
      id: event.id,
      kind: "expense",
      amount: 12,
    }));
    expect(getMockExpenses()).toContainEqual(
      expect.objectContaining({
        title: "شراء مستلزمات اختبار",
        amount: 12,
        treasury_event_id: event.id,
      }),
    );
  });

  it("voids a linked POS expense and treasury event as one audited operation", async () => {
    const event = await addTreasuryEventDurable(
      {
        shiftId: "shift-linked-void",
        kind: "expense",
        source: "cash",
        amount: 9,
        fee: 0,
        note: "مصروف مرتبط",
      },
      {
        kind: "expense",
        category: "supplies",
        title: "مصروف مرتبط",
        amount: 9,
        method: "cash",
        note: "[الدرج النقدي (كاش)]",
        created_by: "المالك",
      },
    );
    const expense = getMockExpenses().find((entry) => entry.treasury_event_id === event.id);
    if (!expense) throw new Error("The mirrored expense should be linked to its treasury event.");

    expect(
      await voidTreasuryEventAndExpenseDurable(
        event.id,
        expense.id,
        "خطأ في التسجيل",
        "المالك",
      ),
    ).toBe(true);

    expect(getMockExpenses().some((entry) => entry.id === expense.id)).toBe(false);
    expect(getTreasuryEvents().find((entry) => entry.id === event.id)).toMatchObject({
      void_reason: "خطأ في التسجيل",
      voided_by: "المالك",
    });
    expect(computeShiftTreasurySummary("shift-linked-void")).toMatchObject({
      cashDelta: 0,
      opsCashDelta: 0,
      eventCount: 0,
    });
  });
});

describe("treasury service receipts and profit ledger", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("assigns a stable receipt number to machine and wallet customer transactions", () => {
    const machine = addTreasuryEvent({
      shiftId: "shift-1",
      kind: "machine_tx",
      source: "machine",
      amount: 100,
      fee: 5,
      serviceType: "airtime",
      note: "شحن رصيد",
      cashierName: "الكاشير",
    });
    const wallet = addTreasuryEvent({
      shiftId: "shift-1",
      kind: "wallet_deposit",
      source: "wallet",
      amount: 200,
      fee: 10,
      note: "تحويل محفظة",
    });

    expect(machine.receiptNo).toBe("TX-000001");
    expect(wallet.receiptNo).toBe("TX-000002");
    expect(getTreasuryEvents().map((event) => event.receiptNo)).toEqual([
      "TX-000002",
      "TX-000001",
    ]);
  });

  it("adds machine and wallet fees to shift service profit without counting the service principal as profit", () => {
    addTreasuryEvent({
      shiftId: "shift-1",
      kind: "machine_tx",
      source: "machine",
      amount: 100,
      fee: 5,
      serviceType: "airtime",
      note: "شحن رصيد",
    });
    addTreasuryEvent({
      shiftId: "shift-1",
      kind: "wallet_deposit",
      source: "wallet",
      amount: 200,
      fee: 10,
      note: "تحويل محفظة",
    });

    const summary = computeShiftTreasurySummary("shift-1");
    expect(summary.machineDelta).toBe(-100);
    expect(summary.walletDelta).toBe(-200);
    expect(summary.opsCashDelta).toBe(315);
    expect(summary.machineFeeProfit).toBe(5);
    expect(summary.walletFeeProfit).toBe(10);
    expect(summary.totalFeeProfit).toBe(15);
  });

  it("migrates old service transactions to receipt numbers without changing their existing IDs or amounts", () => {
    localStorage.setItem(
      "liv:treasury-events-v1",
      JSON.stringify([
        {
          id: "legacy-machine-event",
          shiftId: "shift-old",
          kind: "machine_tx",
          source: "machine",
          amount: 75,
          fee: 3,
          serviceType: "airtime",
          note: "قديم",
          created_at: "2026-12-17T12:00:00.000Z",
        },
      ]),
    );

    const migrated = getTreasuryEvents();
    expect(migrated[0]).toMatchObject({
      id: "legacy-machine-event",
      amount: 75,
      fee: 3,
      receiptNo: "TX-000001",
    });
    expect(getTreasuryEvents()[0]?.receiptNo).toBe("TX-000001");
  });

  it("voids a treasury event without deleting its receipt or applying its balance effects", () => {
    const event = addTreasuryEvent({
      shiftId: "shift-void",
      kind: "machine_tx",
      source: "machine",
      amount: 100,
      fee: 5,
      serviceType: "airtime",
      note: "حركة اختبار",
    });

    expect(voidTreasuryEvent(event.id, "خطأ في القيمة", "مدير المحل")).toBe(true);
    const archived = getTreasuryEvents().find((entry) => entry.id === event.id);
    expect(archived).toMatchObject({
      id: event.id,
      receiptNo: "TX-000001",
      voided_by: "مدير المحل",
      void_reason: "خطأ في القيمة",
    });
    expect(archived?.voided_at).toBeTruthy();
    expect(computeShiftTreasurySummary("shift-void")).toMatchObject({
      machineDelta: 0,
      opsCashDelta: 0,
      machineFeeProfit: 0,
      eventCount: 0,
    });
    expect(voidTreasuryEvent(event.id)).toBe(false);
  });
});
