import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it } from "vitest";

import { loginAsMockRole } from "./mock-auth";
import { financialReportQuery, localDay } from "./reports-data";
import { addTreasuryEvent } from "./treasury";
import { saveMockInvoices } from "./mock-data";
import type { InvoiceDetails } from "./sales-data";

describe("financial report service fees", () => {
  beforeEach(() => {
    localStorage.clear();
    loginAsMockRole("admin", "المالك", "owner@test.local");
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

    const range = { from: localDay(now), to: localDay(now) };
    const queryClient = new QueryClient();
    const report = await queryClient.fetchQuery(financialReportQuery(range));

    expect(report.estimatedCost).toBe(80);
    expect(report.netSales).toBe(100);
    expect(report.netProfit).toBe(35);
    expect(report.dailySeries.find((day) => day.date === localDay(now))?.profit).toBe(35);
  });
});
