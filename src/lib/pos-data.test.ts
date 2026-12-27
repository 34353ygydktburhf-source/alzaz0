import { beforeEach, describe, expect, it } from "vitest";

import { getStoredMockUser, registerLocalAccount } from "@/lib/mock-auth";
import { addMockShiftSale } from "@/lib/mock-data";
import { addTreasuryEvent } from "@/lib/treasury";

import { closeShift, getMockClosedShifts } from "./pos-data";

describe("local shift close reconciliation", () => {
  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    await registerLocalAccount({
      fullName: "المالك",
      email: "owner@test.local",
      password: "StrongPass123",
      role: "admin",
    });
  });

  it("reconciles cash, wallet and machine and stores a closed-shift audit", async () => {
    const user = getStoredMockUser();
    if (!user) throw new Error("Owner test account did not establish a session");

    const openedAt = new Date(Date.now() - 60_000).toISOString();
    const shift = {
      id: "shift-close-reconcile",
      opening_cash: 100,
      opening_wallet: 50,
      opening_machine: 20,
      opened_at: openedAt,
    };
    localStorage.setItem(`liv:mock-shift-${user.id}`, JSON.stringify(shift));

    addMockShiftSale(shift.id, {
      id: "close-cash-sale",
      invoice_no: 7101,
      payment_method: "cash",
      total: 60,
      created_at: new Date().toISOString(),
    });
    addMockShiftSale(shift.id, {
      id: "close-wallet-sale",
      invoice_no: 7102,
      payment_method: "wallet",
      total: 25,
      created_at: new Date().toISOString(),
    });
    addTreasuryEvent({
      shiftId: shift.id,
      kind: "machine_tx",
      source: "machine",
      amount: 5,
      fee: 2,
      serviceType: "airtime",
      cashierName: "الكاشير",
      note: "اختبار إغلاق الوردية",
    });

    const result = await closeShift(168, "مطابقة اختبارية", 73, 14);

    expect(result).toMatchObject({
      opening_cash: 100,
      cash_sales: 60,
      expected_cash: 167,
      counted_cash: 168,
      difference: 1,
      opening_wallet: 50,
      wallet_sales: 25,
      expected_wallet: 75,
      counted_wallet: 73,
      wallet_difference: -2,
      opening_machine: 20,
      expected_machine: 15,
      counted_machine: 14,
      machine_difference: -1,
    });
    expect(localStorage.getItem(`liv:mock-shift-${user.id}`)).toBeNull();
    expect(getMockClosedShifts()[0]).toMatchObject({
      id: expect.stringContaining(shift.id),
      notes: "مطابقة اختبارية",
      cash_difference: 1,
      wallet_difference: -2,
      machine_difference: -1,
    });
  });

  it("rejects negative actual balances before closing a shift", async () => {
    await expect(closeShift(-1, "اختبار")).rejects.toThrow("النقدية الفعلية");
    await expect(closeShift(0, "اختبار", -1, 0)).rejects.toThrow("رصيد المحفظة الفعلي");
    await expect(closeShift(0, "اختبار", 0, -1)).rejects.toThrow("رصيد المكنة الفعلي");
  });
});
