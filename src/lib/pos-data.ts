import { addShiftReport } from "@/lib/shift-reports";
import { getDamagedGoods, isDefectReason } from "@/lib/damaged-goods";
import { deductBatchesAfterSale } from "@/lib/stock-batches";
import { computeShiftTreasurySummary } from "@/lib/treasury";
import { queryOptions } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { syncSnapshotToDesktopDisk, triggerDesktopBackup } from "@/lib/desktop-bridge";
import { getStoredMockUser } from "@/lib/mock-auth";
import {
  addMockCustomer,
  addMockHeldSale,
  addMockInvoice,
  addMockMovement,
  addMockShiftSale,
  adjustMockStock,
  deleteMockHeldSale,
  getMockCustomerPayments,
  getMockSupplierPayments,
  getMockCustomers,
  getMockProducts,
  getMockExpenses,
  getMockHeldSales,
  getMockInvoices,
  getMockReturns,
  getMockShiftSales,
} from "@/lib/mock-data";
import {
  cartSubtotal,
  DEFAULT_CASHIER_MAX_DISCOUNT_PERCENT,
  expectedDrawerCash,
  parseHeldItems,
  round2,
  type CartLine,
  type DiscountInput,
  type PaymentMethod,
} from "@/lib/pos";

export interface Shift {
  id: string;
  opening_cash: number;
  opening_wallet?: number;
  opening_machine?: number;
  opened_at: string;
}

export interface ShiftSale {
  id: string;
  invoice_no: number;
  payment_method: PaymentMethod;
  total: number;
  created_at: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
}

export interface SaleResult {
  sale_id: string;
  invoice_no: number;
  subtotal: number;
  discount: number;
  total: number;
  paid_amount: number;
  change_amount: number;
}

export interface CloseShiftResult {
  opening_cash: number;
  cash_sales: number;
  expected_cash: number;
  counted_cash: number;
  difference: number;
}

export const openShiftQuery = queryOptions({
  queryKey: ["pos-shift", "open"],
  queryFn: async (): Promise<Shift | null> => {
    const mockUser = getStoredMockUser();
    if (mockUser) {
      if (typeof window !== "undefined") {
        const storedShift = localStorage.getItem(`liv:mock-shift-${mockUser.id}`);
        if (storedShift) {
          try {
            return JSON.parse(storedShift) as Shift;
          } catch {
            return null;
          }
        }
      }
      return null;
    }

    const { data: u } = await supabase.auth.getUser();
    if (!u.user) return null;
    const { data, error } = await supabase
      .from("pos_shifts")
      .select("id,opening_cash,opened_at")
      .eq("cashier_id", u.user.id)
      .eq("status", "open")
      .maybeSingle();
    if (error) throw error;
    return data ? { ...data, opening_cash: Number(data.opening_cash) } : null;
  },
});

export const shiftSalesQuery = (shiftId: string) =>
  queryOptions({
    queryKey: ["pos-shift", shiftId, "sales"],
    queryFn: async (): Promise<ShiftSale[]> => {
      const mockUser = getStoredMockUser();
      if (mockUser) {
        return getMockShiftSales(shiftId);
      }
      const { data, error } = await supabase
        .from("sales")
        .select("id,invoice_no,payment_method,total,created_at")
        .eq("shift_id", shiftId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data.map((s) => ({ ...s, total: Number(s.total) }));
    },
    staleTime: 5 * 60 * 1000,
  });

export const customersQuery = queryOptions({
  queryKey: ["customers"],
  queryFn: async (): Promise<Customer[]> => {
    const mockUser = getStoredMockUser();
    if (mockUser) {
      return getMockCustomers();
    }
    const { data, error } = await supabase.from("customers").select("id,name,phone").order("name");
    if (error) throw error;
    return data;
  },
  staleTime: 5 * 60 * 1000,
});

export const storeSettingsQuery = queryOptions({
  queryKey: ["store-settings"],
  queryFn: async () => {
    if (typeof window !== "undefined") {
      const mockSettings = localStorage.getItem("liv:mock-store-settings");
      if (mockSettings) {
        try {
          return JSON.parse(mockSettings) as { cashierMaxDiscountPercent: number };
        } catch {
          // ignore
        }
      }
    }
    if (getStoredMockUser()) {
      return { cashierMaxDiscountPercent: DEFAULT_CASHIER_MAX_DISCOUNT_PERCENT };
    }
    try {
      const { data, error } = await supabase
        .from("store_settings")
        .select("cashier_max_discount_percent")
        .maybeSingle();
      if (error) {
        const msg = error.message ?? "";
        if (
          msg.includes("1016") ||
          msg.includes("Failed to fetch") ||
          msg.includes("NetworkError")
        ) {
          return { cashierMaxDiscountPercent: DEFAULT_CASHIER_MAX_DISCOUNT_PERCENT };
        }
        throw error;
      }
      return {
        cashierMaxDiscountPercent: data
          ? Number(data.cashier_max_discount_percent)
          : DEFAULT_CASHIER_MAX_DISCOUNT_PERCENT,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("1016") || msg.includes("Failed to fetch") || msg.includes("NetworkError")) {
        return { cashierMaxDiscountPercent: DEFAULT_CASHIER_MAX_DISCOUNT_PERCENT };
      }
      throw err;
    }
  },
  staleTime: 5 * 60 * 1000,
});

/** Today's totals (own sales for cashiers, all sales for managers and admins). */
export const todaySalesQuery = queryOptions({
  queryKey: ["sales", "today"],
  queryFn: async () => {
    const mockUser = getStoredMockUser();
    if (mockUser && typeof window !== "undefined") {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      const startMs = start.getTime();
      const todayInvoices = getMockInvoices().filter(
        (inv) => new Date(inv.sale.created_at).getTime() >= startMs,
      );
      return {
        total: round2(todayInvoices.reduce((s, inv) => s + Number(inv.sale.total), 0)),
        count: todayInvoices.length,
      };
    }
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const { data, error } = await supabase
      .from("sales")
      .select("total")
      .gte("created_at", start.toISOString());
    if (error) throw error;
    return { total: data.reduce((s, r) => s + Number(r.total), 0), count: data.length };
  },
  staleTime: 5 * 60 * 1000,
});

export async function openShift(
  openingCash: number,
  openingWallet = 0,
  openingMachine = 0,
) {
  const mockUser = getStoredMockUser();
  if (mockUser && typeof window !== "undefined") {
    const shift: Shift = {
      id: "mock-shift-" + Date.now(),
      opening_cash: openingCash,
      opening_wallet: openingWallet,
      opening_machine: openingMachine,
      opened_at: new Date().toISOString(),
    };
    try {
      localStorage.setItem(`liv:mock-shift-${mockUser.id}`, JSON.stringify(shift));
      void syncSnapshotToDesktopDisk();
    } catch {
      // ignore storage errors
    }
    return;
  }
  const { error } = await supabase.rpc("open_shift", { p_opening_cash: openingCash });
  if (error) throw error;
}

export async function closeShift(countedCash: number, notes: string): Promise<CloseShiftResult> {
  const mockUser = getStoredMockUser();
  if (mockUser && typeof window !== "undefined") {
    const stored = localStorage.getItem(`liv:mock-shift-${mockUser.id}`);
    let shift: Partial<Shift> = { opening_cash: 0, id: "mock-shift-default" };
    if (stored) {
      try {
        shift = JSON.parse(stored) as Partial<Shift>;
      } catch {
        shift = { opening_cash: 0, id: "mock-shift-default" };
      }
    }
    const shiftSales = getMockShiftSales(shift.id || "mock-shift-default");
    const cashSales = shiftSales
      .filter((s) => s.payment_method === "cash")
      .reduce((a, s) => a + Number(s.total), 0);
    const openingCash = Number(shift.opening_cash) || 0;
    const openedMs = shift.opened_at ? new Date(shift.opened_at).getTime() : 0;
    const inShift = (iso?: string) => !openedMs || (iso ? new Date(iso).getTime() >= openedMs : false);
    const cashRefundsOnly = getMockReturns()
      .filter((r) => r.refund_method === "cash" && inShift(r.created_at))
      .reduce((a, r) => a + Number(r.total), 0);
    const cashExpenses = getMockExpenses()
      .filter((e) => e.kind === "expense" && e.method === "cash" && inShift(e.created_at))
      .reduce((a, e) => a + Number(e.amount), 0);
    const cashCustomerPayments = getMockCustomerPayments()
      .filter((p) => p.method === "cash" && inShift(p.created_at))
      .reduce((a, p) => a + Number(p.amount), 0);
    const cashDeposits = getMockExpenses()
      .filter((e) => e.kind === "deposit" && e.method === "cash" && inShift(e.created_at))
      .reduce((a, e) => a + Number(e.amount), 0);
    const cashSupplierPayments = getMockSupplierPayments()
      .filter((p) => p.method === "cash" && inShift(p.created_at))
      .reduce((a, p) => a + Number(p.amount), 0);
    const cashRefunds = round2(cashRefundsOnly + cashExpenses + cashSupplierPayments);
    const cashCollections = round2(cashCustomerPayments + cashDeposits);
    const treasuryOps = computeShiftTreasurySummary(shift.id || "mock-shift-default");
    const expectedCash = round2(
      expectedDrawerCash(openingCash, cashSales, cashRefunds, cashCollections) +
        treasuryOps.opsCashDelta,
    );
    const openingWallet = Number(shift.opening_wallet) || 0;
    const openingMachine = Number(shift.opening_machine) || 0;
    const salesTotal = round2(shiftSales.reduce((a, s) => a + Number(s.total), 0));
    const walletSales = round2(
      shiftSales.filter((s) => s.payment_method === "wallet").reduce((a, s) => a + Number(s.total), 0),
    );
    const cardSales = round2(
      shiftSales.filter((s) => s.payment_method === "card").reduce((a, s) => a + Number(s.total), 0),
    );
    const creditSales = round2(
      shiftSales.filter((s) => s.payment_method === "credit").reduce((a, s) => a + Number(s.total), 0),
    );
    const shiftReturns = getMockReturns().filter((r) => inShift(r.created_at));
    const damagedReturns = shiftReturns.filter((r) => isDefectReason(r.reason ?? ""));
    const normalReturns = shiftReturns.filter((r) => !isDefectReason(r.reason ?? ""));
    const damagedGoodsLoss = round2(
      getDamagedGoods()
        .filter((d) => inShift(d.created_at))
        .reduce((a, d) => a + (Number(d.totalCostLoss) || 0), 0),
    );
    const opsFeeProfit = round2(
      (Number(treasuryOps.walletFeeProfit) || 0) + (Number(treasuryOps.machineFeeProfit) || 0),
    );
    const closedAt = new Date().toISOString();
    addShiftReport({
      shiftId: shift.id || "mock-shift-default",
      cashierName: mockUser.fullName || mockUser.email || "المستخدم",
      openedAt: shift.opened_at || closedAt,
      closedAt,
      notes: notes.trim(),
      openingCash,
      openingWallet,
      openingMachine,
      salesCount: shiftSales.length,
      salesTotal,
      cashSales,
      walletSales,
      cardSales,
      creditSales,
      normalReturnsCount: normalReturns.length,
      normalReturnsTotal: round2(normalReturns.reduce((a, r) => a + Number(r.total), 0)),
      damagedReturnsCount: damagedReturns.length,
      damagedReturnsTotal: round2(damagedReturns.reduce((a, r) => a + Number(r.total), 0)),
      expensesTotal: cashExpenses,
      supplierPaymentsTotal: cashSupplierPayments,
      customerCollectionsTotal: cashCustomerPayments,
      depositsTotal: cashDeposits,
      damagedGoodsLoss,
      opsCashDelta: treasuryOps.opsCashDelta,
      walletDelta: treasuryOps.walletDelta,
      machineDelta: treasuryOps.machineDelta,
      opsFeeProfit,
      closingWallet: round2(openingWallet + treasuryOps.walletDelta),
      closingMachine: round2(openingMachine + treasuryOps.machineDelta),
      expectedCash,
      countedCash: round2(countedCash),
      difference: round2(countedCash - expectedCash),
    });

    localStorage.removeItem(`liv:mock-shift-${mockUser.id}`);
    void triggerDesktopBackup("shift_close");
    return {
      opening_cash: round2(openingCash),
      cash_sales: round2(cashSales),
      expected_cash: expectedCash,
      counted_cash: round2(countedCash),
      difference: round2(countedCash - expectedCash),
    };
  }
  const { data, error } = await supabase.rpc("close_shift", {
    p_counted_cash: countedCash,
    p_notes: notes,
  });
  if (error) throw error;
  const r = data as Record<string, number>;
  return {
    opening_cash: Number(r["opening_cash"]),
    cash_sales: Number(r["cash_sales"]),
    expected_cash: Number(r["expected_cash"]),
    counted_cash: Number(r["counted_cash"]),
    difference: Number(r["difference"]),
  };
}

function nextMockInvoiceNo(): number {
  const fallback = 1001;
  if (typeof window === "undefined") return fallback;
  const key = "liv:mock-invoice-seq";
  const current = Number(localStorage.getItem(key) ?? "1000");
  const next = Number.isFinite(current) && current >= 1000 ? Math.floor(current) + 1 : fallback;
  try {
    localStorage.setItem(key, String(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export async function completeSale(input: {
  lines: CartLine[];
  discount: number;
  method: PaymentMethod;
  paid: number;
  customerId: string | null;
}): Promise<SaleResult> {
  const mockUser = getStoredMockUser();
  if (mockUser) {
    const subtotal = input.lines.reduce((s, l) => s + l.price * l.quantity, 0);
    const total = Math.max(0, subtotal - input.discount);
    const invoiceNo = nextMockInvoiceNo();
    const saleResult: SaleResult = {
      sale_id: "mock-sale-" + Date.now(),
      invoice_no: invoiceNo,
      subtotal,
      discount: input.discount,
      total,
      paid_amount: input.paid,
      change_amount: Math.max(0, input.paid - total),
    };

    if (typeof window !== "undefined") {
      const nowIso = new Date().toISOString();
      const shiftKey = `liv:mock-shift-${mockUser.id}`;
      const storedShift = localStorage.getItem(shiftKey);
      let shiftId = "mock-shift-default";
      if (storedShift) {
        try {
          shiftId = (JSON.parse(storedShift) as Partial<Shift>).id || "mock-shift-default";
        } catch {
          shiftId = "mock-shift-default";
        }
      }
      addMockShiftSale(shiftId, {
        id: saleResult.sale_id,
        invoice_no: invoiceNo,
        payment_method: input.method,
        total,
        created_at: nowIso,
      });

      // Deduct stock and log inventory movement for each sold item
      for (const l of input.lines) {
        if (!l.productId.startsWith("custom-") && !l.productId.startsWith("service-")) {
          adjustMockStock(l.productId, -l.quantity);
          addMockMovement({
            product_id: l.productId,
            movement_type: "out",
            quantity: l.quantity,
            reason: `مبيعات فاتورة #${invoiceNo}`,
          });
        }
      }

      // Deduct sold quantities from LIFO warehouse batches (newest first)
      deductBatchesAfterSale(
        input.lines.map((l) => ({
          productId: l.productId,
          quantity: l.quantity,
          batchId: l.batchId ?? null,
        })),
      );

      // Store complete InvoiceDetails for Invoices & Returns screens
      const customer = input.customerId
        ? (getMockCustomers().find((c) => c.id === input.customerId) ?? null)
        : null;
      addMockInvoice({
        sale: {
          id: saleResult.sale_id,
          invoice_no: invoiceNo,
          created_at: nowIso,
          payment_method: input.method,
          subtotal,
          discount: input.discount,
          total,
          paid_amount: input.paid,
          change_amount: saleResult.change_amount,
          cashier_name: mockUser.fullName,
          customer_id: customer?.id ?? null,
          customer_name: customer?.name ?? null,
          customer_phone: customer?.phone ?? null,
        },
        items: input.lines.map((l, idx) => {
          const prod = getMockProducts().find((p) => p.id === l.productId);
          const frozenCost = round2(l.cost ?? Number(prod?.cost ?? 0));
          return {
            id: `${saleResult.sale_id}-item-${idx + 1}`,
            product_id: l.productId,
            product_name: l.name,
            unit: l.unit,
            quantity: l.quantity,
            unit_price: l.price,
            unit_cost: frozenCost,
            batch_id: l.batchId ?? null,
            line_total: round2(l.price * l.quantity),
            returned_quantity: 0,
          };
        }),
        returns: [],
        refunded: 0,
      });
      void syncSnapshotToDesktopDisk();
    }

    return saleResult;
  }

  const rpcPaymentMethod: "cash" | "card" | "wallet" | "credit" =
    input.method === "instapay" || input.method === "transfer" ? "card" : input.method;

  const { data, error } = await supabase.rpc("complete_sale", {
    p_items: input.lines.map((l) => ({ product_id: l.productId, quantity: l.quantity })),
    p_discount: input.discount,
    p_payment_method: rpcPaymentMethod,
    p_paid: input.paid,
    ...(input.customerId ? { p_customer_id: input.customerId } : {}),
  });
  if (error) throw error;
  const r = data as Record<string, number | string>;
  return {
    sale_id: String(r["sale_id"]),
    invoice_no: Number(r["invoice_no"]),
    subtotal: Number(r["subtotal"]),
    discount: Number(r["discount"]),
    total: Number(r["total"]),
    paid_amount: Number(r["paid_amount"]),
    change_amount: Number(r["change_amount"]),
  };
}

export async function addCustomer(name: string, phone: string): Promise<Customer> {
  const mockUser = getStoredMockUser();
  if (mockUser) {
    const newCust: Customer = {
      id: "mock-cust-" + Date.now(),
      name: name.trim(),
      phone: phone.trim() || null,
    };
    addMockCustomer(newCust);
    return newCust;
  }

  const { data, error } = await supabase
    .from("customers")
    .insert({ name: name.trim(), phone: phone.trim() || null })
    .select("id,name,phone")
    .single();
  if (error) throw error;
  return data;
}

/* ---------------------------------------------------------------- Held invoices */

export interface HeldSale {
  id: string;
  hold_no: number;
  held_by_name: string;
  note: string;
  items: CartLine[];
  discount: DiscountInput | null;
  subtotal: number;
  created_at: string;
}

const HELD_COLUMNS =
  "id,hold_no,held_by_name,note,items,discount_mode,discount_value,subtotal,created_at";

type HeldRow = {
  id: string;
  hold_no: number;
  held_by_name: string;
  note: string;
  items: unknown;
  discount_mode: string | null;
  discount_value: number;
  subtotal: number;
  created_at: string;
};

function toHeldSale(r: HeldRow): HeldSale {
  const value = Number(r.discount_value);
  const mode =
    r.discount_mode === "percent" || r.discount_mode === "amount" ? r.discount_mode : null;
  return {
    id: r.id,
    hold_no: Number(r.hold_no),
    held_by_name: r.held_by_name,
    note: r.note,
    items: parseHeldItems(r.items),
    discount: mode && value > 0 ? { mode, value } : null,
    subtotal: Number(r.subtotal),
    created_at: r.created_at,
  };
}

/** All held invoices, shared by every cashier and shift. */
export const heldSalesQuery = queryOptions({
  queryKey: ["held-sales"],
  queryFn: async (): Promise<HeldSale[]> => {
    const mockUser = getStoredMockUser();
    if (mockUser) {
      const mockHeld = getMockHeldSales();
      return mockHeld.map((r) => ({
        id: r.id,
        hold_no: r.hold_no,
        held_by_name: r.held_by_name,
        note: r.note,
        items: parseHeldItems(r.items),
        discount:
          r.discount_mode && r.discount_value > 0
            ? { mode: r.discount_mode, value: r.discount_value }
            : null,
        subtotal: Number(r.subtotal),
        created_at: r.created_at,
      }));
    }
    const { data, error } = await supabase
      .from("held_sales")
      .select(HELD_COLUMNS)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data as HeldRow[]).map(toHeldSale);
  },
  staleTime: 0,
});

export async function holdSale(input: {
  lines: CartLine[];
  discount: DiscountInput | null;
  note: string;
  shiftId: string;
  heldByName?: string;
}) {
  const mockUser = getStoredMockUser();
  if (mockUser) {
    addMockHeldSale({
      held_by_name: input.heldByName || mockUser.fullName || "الكاشير",
      note: input.note.trim().slice(0, 200),
      items: input.lines.map((l) => ({ ...l })),
      discount_mode: input.discount && input.discount.value > 0 ? input.discount.mode : null,
      discount_value: input.discount && input.discount.value > 0 ? input.discount.value : 0,
      subtotal: cartSubtotal(input.lines),
    });
    return;
  }
  const { error } = await supabase.from("held_sales").insert({
    shift_id: input.shiftId,
    note: input.note.trim().slice(0, 200),
    items: input.lines.map((l) => ({ ...l })) as unknown as Json,
    discount_mode: input.discount && input.discount.value > 0 ? input.discount.mode : null,
    discount_value: input.discount && input.discount.value > 0 ? input.discount.value : 0,
    subtotal: cartSubtotal(input.lines),
  });
  if (error) throw error;
}

/** Removes a held invoice and returns it; fails if another cashier already took or cancelled it. */
export async function takeHeldSale(id: string): Promise<HeldSale> {
  const mockUser = getStoredMockUser();
  if (mockUser) {
    const deleted = deleteMockHeldSale(id);
    if (!deleted) throw new Error("هذه الفاتورة لم تعد معلقة");
    return {
      id: deleted.id,
      hold_no: deleted.hold_no,
      held_by_name: deleted.held_by_name,
      note: deleted.note,
      items: parseHeldItems(deleted.items),
      discount:
        deleted.discount_mode && deleted.discount_value > 0
          ? { mode: deleted.discount_mode, value: deleted.discount_value }
          : null,
      subtotal: Number(deleted.subtotal),
      created_at: deleted.created_at,
    };
  }
  const { data, error } = await supabase
    .from("held_sales")
    .delete()
    .eq("id", id)
    .select(HELD_COLUMNS);
  if (error) throw error;
  const row = (data as HeldRow[])[0];
  if (!row) throw new Error("هذه الفاتورة لم تعد معلقة — ربما استكملها كاشير آخر");
  return toHeldSale(row);
}
