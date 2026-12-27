import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it } from "vitest";

import { registerLocalAccount } from "./mock-auth";
import { financialReportQuery } from "./reports-data";
import { addTreasuryEvent, voidTreasuryEvent } from "./treasury";
import { saveMockInvoices, saveMockReturns } from "./mock-data";
import type { InvoiceDetails } from "./sales-data";

const localDayForTest = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

describe("financial report service fees", () => {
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

  it("records a normal return's refund and cost recovery on the return date", async () => {
    const now = new Date();
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    const returnEntry = {
      id: "report-return-1",
      return_no: 9901,
      created_at: now.toISOString(),
      total: 100,
      refund_method: "cash" as const,
      reason: "مرتجع عادي",
      cashier_name: "الكاشير",
      items: [{ sale_item_id: "report-return-item", product_name: "منتج", quantity: 1, refund_amount: 100 }],
    };
    const invoice: InvoiceDetails = {
      sale: {
        id: "report-sale-before-range",
        invoice_no: 9900,
        created_at: yesterday.toISOString(),
        payment_method: "cash",
        subtotal: 100,
        discount: 0,
        total: 100,
        paid_amount: 100,
        change_amount: 0,
        cashier_name: "الكاشير",
        customer_id: null,
        customer_name: null,
        customer_phone: null,
      },
      items: [
        {
          id: "report-return-item",
          product_id: null,
          product_name: "منتج",
          unit: "قطعة",
          unit_price: 100,
          unit_cost: 80,
          quantity: 1,
          line_total: 100,
          returned_quantity: 1,
        },
      ],
      returns: [returnEntry],
      refunded: 100,
    };
    saveMockInvoices([invoice]);
    saveMockReturns([
      {
        id: returnEntry.id,
        return_no: returnEntry.return_no,
        invoice_no: invoice.sale.invoice_no,
        created_at: returnEntry.created_at,
        total: returnEntry.total,
        refund_method: returnEntry.refund_method,
        reason: returnEntry.reason,
        cashier_name: returnEntry.cashier_name,
      },
    ]);

    const day = localDayForTest(now);
    const report = await new QueryClient().fetchQuery(
      financialReportQuery({ from: day, to: day }),
    );

    expect(report.netSales).toBe(-100);
    expect(report.estimatedCost).toBe(0);
    expect(report.netProfit).toBe(-20);
    expect(report.dailySeries.find((point) => point.date === day)?.profit).toBe(-20);
  });

  it("includes machine and wallet commissions in daily and period net profit", async () => {
    const now = new Date();
    const nowIso = now.toISOString();
    const invoice: InvoiceDetails = {
      sale: {
        id: "report-sale-1",
        invoice_no: 9002,
        created_at: nowIso,
        payment_method: "cash",
        subtotal: 100,
        discount: 0,
        total: 100,
        paid_amount: 100,
        change_amount: 0,
        cashier_name: "الكاشير",
        customer_id: null,
        customer_name: null,
        customer_phone: null,
      },
      items: [
        {
          id: "report-item-1",
          product_id: null,
          product_name: "منتج بتكلفة محفوظة",
          unit: "قطعة",
          unit_price: 100,
          unit_cost: 80,
          quantity: 1,
          line_total: 100,
          returned_quantity: 0,
        },
      ],
      returns: [],
      refunded: 0,
    };
    saveMockInvoices([invoice]);

    addTreasuryEvent({
      shiftId: "report-shift",
      kind: "machine_tx",
      source: "machine",
      amount: 100,
      fee: 5,
      serviceType: "airtime",
      note: "شحن رصيد",
    });
    addTreasuryEvent({
      shiftId: "report-shift",
      kind: "wallet_deposit",
      source: "wallet",
      amount: 200,
      fee: 10,
      note: "تحويل محفظة",
    });

    const day = localDayForTest(now);
    const range = { from: day, to: day };
    const queryClient = new QueryClient();
    const report = await queryClient.fetchQuery(financialReportQuery(range));

    expect(report.estimatedCost).toBe(80);
    expect(report.netSales).toBe(100);
    expect(report.netProfit).toBe(35);
    expect(report.dailySeries.find((point) => point.date === day)?.profit).toBe(35);
  });

  it("includes machine-account expenses and ignores voided service commissions", async () => {
    const now = new Date();
    const nowIso = now.toISOString();
    const invoice: InvoiceDetails = {
      sale: {
        id: "report-sale-machine-expense",
        invoice_no: 9003,
        created_at: nowIso,
        payment_method: "cash",
        subtotal: 100,
        discount: 0,
        total: 100,
        paid_amount: 100,
        change_amount: 0,
        cashier_name: "الكاشير",
        customer_id: null,
        customer_name: null,
        customer_phone: null,
      },
      items: [{
        id: "report-machine-expense-item",
        product_id: null,
        product_name: "صنف اختبار",
        unit: "قطعة",
        unit_price: 100,
        unit_cost: 80,
        quantity: 1,
        line_total: 100,
        returned_quantity: 0,
      }],
      returns: [],
      refunded: 0,
    };
    saveMockInvoices([invoice]);

    addTreasuryEvent({
      shiftId: "report-machine-expense",
      kind: "expense",
      source: "machine",
      amount: 8,
      fee: 0,
      note: "مصروف من رصيد المكنة",
    });
    const voidedFee = addTreasuryEvent({
      shiftId: "report-machine-expense",
      kind: "machine_tx",
      source: "machine",
      amount: 50,
      fee: 20,
      serviceType: "airtime",
      note: "عملية أُلغيت",
    });
    expect(voidTreasuryEvent(voidedFee.id, "إلغاء اختبار", "المالك")).toBe(true);

    const day = localDayForTest(now);
    const report = await new QueryClient().fetchQuery(
      financialReportQuery({ from: day, to: day }),
    );

    expect(report.netProfit).toBe(12);
    expect(report.dailySeries.find((point) => point.date === day)?.profit).toBe(12);
  });
});
