import { getTreasuryEvents } from "@/lib/treasury";
import { getDamagedGoods } from "@/lib/damaged-goods";
import { saveExportedFile } from "@/lib/desktop-bridge";
import { queryOptions } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { getStoredMockUser } from "@/lib/mock-auth";
import {
  getAllMockSales,
  getMockExpenses,
  getMockInvoices,
  getMockProducts,
  getMockReturns,
} from "@/lib/mock-data";
import { PAYMENT_LABELS, PAYMENT_METHODS, round2, type PaymentMethod } from "@/lib/pos";
import { calculatePeriodNetSales } from "@/lib/sales";
import { getProductDiscountLogs } from "@/lib/product-discounts";
import { localDay, type DateRange } from "@/lib/sales-data";
import { collectReturnedQuantitiesByPeriod } from "@/lib/period-returns";

export type ReportPeriod = "today" | "7d" | "30d" | "month" | "custom";

export interface DailyPoint {
  date: string;
  label: string;
  sales: number;
  profit: number;
  count: number;
}

export interface PaymentBreakdownRow {
  method: PaymentMethod;
  label: string;
  amount: number;
  profit: number;
  count: number;
  percent: number;
}

export interface TopProductRow {
  productId: string;
  name: string;
  quantity: number;
  revenue: number;
  cost: number;
  profit: number;
}

export interface CashierPerformanceRow {
  cashierId: string;
  cashierName: string;
  invoiceCount: number;
  totalSales: number;
}

export interface RecentInvoiceRow {
  id: string;
  invoice_no: number;
  created_at: string;
  payment_method: PaymentMethod;
  total: number;
  cashier_name: string;
}

export interface FinancialReportData {
  /** Source used to value sold goods in the COGS/profit calculation. */
  costBasis: "stored_sale_cost_with_legacy_fallback" | "current_product_cost";
  grossSales: number;
  discounts: number;
  productDiscounts: number;
  refunds: number;
  netSales: number;
  estimatedCost: number;
  netProfit: number;
  profitMargin: number;
  invoiceCount: number;
  averageOrderValue: number;
  paymentBreakdown: PaymentBreakdownRow[];
  dailySeries: DailyPoint[];
  topProducts: TopProductRow[];
  cashierPerformance: CashierPerformanceRow[];
  recentInvoices: RecentInvoiceRow[];
}

const INSTALL_DAY_KEY = "liv:app-install-day";

/** Returns the local YYYY-MM-DD day when the app was first opened (persisted locally). */
export function getAppInstallDay(): string {
  const today = localDay(new Date());
  if (typeof window === "undefined") return today;
  const saved = localStorage.getItem(INSTALL_DAY_KEY);
  if (saved && /^\d{4}-\d{2}-\d{2}$/.test(saved)) return saved;
  try {
    localStorage.setItem(INSTALL_DAY_KEY, today);
  } catch {
    // ignore storage errors
  }
  return today;
}

export function getPeriodRange(period: Exclude<ReportPeriod, "custom">): DateRange {
  const now = new Date();
  const to = localDay(now);
  const fromDate = new Date(now);

  if (period === "today") {
    return { from: to, to };
  }
  if (period === "7d") {
    fromDate.setDate(fromDate.getDate() - 6);
  } else if (period === "30d") {
    fromDate.setDate(fromDate.getDate() - 29);
  } else {
    fromDate.setDate(1);
  }
  return { from: localDay(fromDate), to };
}

function parseIsoDay(isoDay: string): [number, number, number] {
  const parts = isoDay.split("-").map(Number);
  return [parts[0] || 2026, parts[1] || 1, parts[2] || 1];
}

function enumerateDays(from: string, to: string): string[] {
  const effectiveFrom = from;
  if (effectiveFrom > to) return [to];
  const days: string[] = [];
  const [fy, fm, fd] = parseIsoDay(effectiveFrom);
  const [ty, tm, td] = parseIsoDay(to);
  const cur = new Date(fy, fm - 1, fd);
  const end = new Date(ty, tm - 1, td);
  let guard = 0;
  while (cur <= end && guard < 366) {
    days.push(localDay(cur));
    cur.setDate(cur.getDate() + 1);
    guard++;
  }
  return days;
}

function shortDayLabel(isoDay: string): string {
  const [y, m, d] = parseIsoDay(isoDay);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString("ar-EG", { day: "numeric", month: "short" });
}

function dayStartIso(day: string, offsetDays = 0): string {
  const [y, m, d] = parseIsoDay(day);
  return new Date(y, m - 1, d + offsetDays).toISOString();
}

export const financialReportQuery = (range: DateRange) =>
  queryOptions({
    queryKey: ["financial-report", range.from, range.to],
    queryFn: async (): Promise<FinancialReportData> => {
      const mockUser = getStoredMockUser();
      const daysList = enumerateDays(range.from, range.to);
      const fromIso = dayStartIso(range.from);
      const toIso = dayStartIso(range.to, 1);

      if (mockUser) {
        const products = getMockProducts();
        const costByProduct = new Map<string, number>(
          products.map((p) => [p.id, Number(p.cost ?? 0)]),
        );

        const allMockInvoices = getMockInvoices();
        const periodInvoices = allMockInvoices.filter(
          (d) => d.sale.created_at >= fromIso && d.sale.created_at < toIso,
        );

        // Include return events for older invoices as well: a later-period return
        // reverses the original sale-time COGS in the period the return is recorded.
        const returnedQtyInPeriod = collectReturnedQuantitiesByPeriod(
          allMockInvoices,
          fromIso,
          toIso,
        );

        const invoiceIds = new Set(periodInvoices.map((d) => d.sale.id));

        // Legacy fallback: include any shift sale that lacks a full InvoiceDetails record
        const legacySales = getAllMockSales().filter(
          (s) => s.created_at >= fromIso && s.created_at < toIso && !invoiceIds.has(s.id),
        );

        const periodReturns = getMockReturns().filter(
          (r) => r.created_at >= fromIso && r.created_at < toIso,
        );
        const periodExpensesList = getMockExpenses().filter(
          (e) => e.kind === "expense" && e.created_at >= fromIso && e.created_at < toIso,
        );

        const productDiscounts = round2(
          getProductDiscountLogs()
            .filter((l) => l.created_at >= fromIso && l.created_at < toIso)
            .reduce((acc, l) => acc + l.discountAmount, 0),
        );

        const subtotalSum = round2(
          periodInvoices.reduce((acc, d) => acc + Number(d.sale.subtotal), 0) +
            legacySales.reduce((acc, s) => acc + Number(s.total), 0),
        );
        const discounts = round2(
          periodInvoices.reduce((acc, d) => acc + Number(d.sale.discount ?? 0), 0),
        );
        const totalCollected = round2(
          periodInvoices.reduce((acc, d) => acc + Number(d.sale.total), 0) +
            legacySales.reduce((acc, s) => acc + Number(s.total), 0),
        );
        const refunds = round2(periodReturns.reduce((acc, r) => acc + Number(r.total), 0));
        const netSales = calculatePeriodNetSales(totalCollected, refunds);
        const periodExpenses = round2(
          periodExpensesList.reduce((acc, e) => acc + Number(e.amount), 0),
        );

        // Compute real COGS & real top products from actual invoice line items
        let totalCost = 0;
        const costBySale = new Map<string, number>();
        const productAgg = new Map<string, TopProductRow>();

        for (const inv of periodInvoices) {
          let saleCost = 0;
          for (const item of inv.items) {
            const qty = Number(item.quantity ?? 0);
            const returnedQty = returnedQtyInPeriod.get(item.id) ?? 0;
            const netQty = Math.max(0, qty - returnedQty);
            if (netQty <= 0) continue;

            const unitCost =
              item.unit_cost !== undefined
                ? Number(item.unit_cost)
                : item.product_id
                  ? (costByProduct.get(item.product_id) ?? 0)
                  : 0;
            const unitPrice = Number(item.unit_price ?? 0);
            // Book the full original sale cost, then reverse returned cost
            // separately in the period when the return event occurred.
            const itemCost = round2(unitCost * qty);
            const itemRevenue = round2(
              qty > 0 && returnedQty > 0
                ? unitPrice * netQty
                : Number(item.line_total ?? unitPrice * netQty),
            );

            saleCost += itemCost;
            totalCost += itemCost;

            const key = item.product_id ?? item.product_name;
            const prev = productAgg.get(key) ?? {
              productId: key,
              name: item.product_name,
              quantity: 0,
              revenue: 0,
              cost: 0,
              profit: 0,
            };
            const revenue = round2(prev.revenue + itemRevenue);
            const cost = round2(prev.cost + itemCost);
            productAgg.set(key, {
              ...prev,
              quantity: round2(prev.quantity + netQty),
              revenue,
              cost,
              profit: round2(revenue - cost),
            });
          }
          costBySale.set(inv.sale.id, round2(saleCost));
        }

        let returnCostInPeriod = 0;
        const returnCostByPaymentMethod = new Map<PaymentMethod, number>();
        const returnCostByDay = new Map<string, number>();
        for (const invoice of allMockInvoices) {
          for (const returnRecord of invoice.returns ?? []) {
            if (returnRecord.created_at < fromIso || returnRecord.created_at >= toIso) continue;
            for (const returnedLine of returnRecord.items ?? []) {
              let saleItemId = returnedLine.sale_item_id;
              if (!saleItemId) {
                const matchingItems = invoice.items.filter(
                  (item) => item.product_name === returnedLine.product_name,
                );
                if (matchingItems.length === 1) saleItemId = matchingItems[0]?.id;
              }
              if (!saleItemId) continue;
              const item = invoice.items.find((candidate) => candidate.id === saleItemId);
              const qty = Number(returnedLine.quantity);
              if (!item || !Number.isFinite(qty) || qty <= 0) continue;
              const unitCost =
                item.unit_cost !== undefined
                  ? Number(item.unit_cost)
                  : item.product_id
                    ? (costByProduct.get(item.product_id) ?? 0)
                    : 0;
              const reversal = round2(unitCost * qty);
              returnCostInPeriod = round2(returnCostInPeriod + reversal);
              returnCostByPaymentMethod.set(
                invoice.sale.payment_method,
                round2(
                  (returnCostByPaymentMethod.get(invoice.sale.payment_method) ?? 0) + reversal,
                ),
              );
              const returnDay = localDay(new Date(returnRecord.created_at));
              returnCostByDay.set(
                returnDay,
                round2((returnCostByDay.get(returnDay) ?? 0) + reversal),
              );
            }
          }
        }

        const estimatedCost = round2(totalCost - returnCostInPeriod);
        const grossProfit = round2(netSales - estimatedCost);
        const periodDamagedList = getDamagedGoods().filter(
          (d) => d.created_at >= fromIso && d.created_at < toIso,
        );
        const periodDamagedLoss = round2(
          periodDamagedList.reduce((sum, d) => sum + (Number(d.totalCostLoss) || 0), 0),
        );
        const periodTreasuryList = getTreasuryEvents().filter(
          (e) => e.created_at >= fromIso && e.created_at < toIso && Number(e.fee) > 0,
        );
        const periodFeeProfit = round2(
          periodTreasuryList.reduce((sum, e) => sum + (Number(e.fee) || 0), 0),
        );
        const netProfit = round2(
          grossProfit - periodExpenses - periodDamagedLoss + periodFeeProfit,
        );
        const profitMargin = netSales > 0 ? round2((netProfit / netSales) * 100) : 0;
        const invoiceCount = periodInvoices.length + legacySales.length;
        const averageOrderValue = invoiceCount > 0 ? round2(totalCollected / invoiceCount) : 0;

        // Payment breakdown (actual totals minus refunds by method, real COGS)
        const paymentBreakdown: PaymentBreakdownRow[] = PAYMENT_METHODS.map((m) => {
          const matchingInv = periodInvoices.filter((d) => d.sale.payment_method === m);
          const matchingLegacy = legacySales.filter((s) => s.payment_method === m);
          const matchingRefunds = periodReturns.filter((r) => r.refund_method === m);
          const collected = round2(
            matchingInv.reduce((acc, d) => acc + Number(d.sale.total), 0) +
              matchingLegacy.reduce((acc, s) => acc + Number(s.total), 0),
          );
          const refundedAmount = round2(
            matchingRefunds.reduce((acc, r) => acc + Number(r.total), 0),
          );
          const netMethodAmount = calculatePeriodNetSales(collected, refundedAmount);
          const methodCost = round2(
            matchingInv.reduce((acc, d) => acc + (costBySale.get(d.sale.id) ?? 0), 0) -
              (returnCostByPaymentMethod.get(m) ?? 0),
          );
          return {
            method: m,
            label: PAYMENT_LABELS[m],
            amount: netMethodAmount,
            profit: round2(netMethodAmount - methodCost),
            count: matchingInv.length + matchingLegacy.length,
            percent: netSales > 0 ? round2((netMethodAmount / netSales) * 100) : 0,
          };
        });

        // Daily series (real sales - refunds, real profit = sales - refunds - COGS - daily expenses)
        const dayAgg = new Map<
          string,
          {
            sales: number;
            cost: number;
            refunds: number;
            expenses: number;
            damaged: number;
            feeProfit: number;
            count: number;
          }
        >();
        const getDay = (day: string) =>
          dayAgg.get(day) ?? {
            sales: 0,
            cost: 0,
            refunds: 0,
            expenses: 0,
            damaged: 0,
            feeProfit: 0,
            count: 0,
          };

        for (const inv of periodInvoices) {
          const day = localDay(new Date(inv.sale.created_at));
          const prev = getDay(day);
          dayAgg.set(day, {
            ...prev,
            sales: round2(prev.sales + Number(inv.sale.total)),
            cost: round2(prev.cost + (costBySale.get(inv.sale.id) ?? 0)),
            count: prev.count + 1,
          });
        }
        for (const s of legacySales) {
          const day = localDay(new Date(s.created_at));
          const prev = getDay(day);
          dayAgg.set(day, {
            ...prev,
            sales: round2(prev.sales + Number(s.total)),
            count: prev.count + 1,
          });
        }
        for (const r of periodReturns) {
          const day = localDay(new Date(r.created_at));
          const prev = getDay(day);
          dayAgg.set(day, {
            ...prev,
            refunds: round2(prev.refunds + Number(r.total)),
          });
        }
        // Reverse original sale-time COGS on the day the return is processed.
        for (const [day, returnCost] of returnCostByDay) {
          const prev = getDay(day);
          dayAgg.set(day, {
            ...prev,
            cost: round2(prev.cost - returnCost),
          });
        }
        for (const e of periodExpensesList) {
          const day = localDay(new Date(e.created_at));
          const prev = getDay(day);
          dayAgg.set(day, {
            ...prev,
            expenses: round2(prev.expenses + Number(e.amount)),
          });
        }
        for (const d of periodDamagedList) {
          const day = localDay(new Date(d.created_at));
          const prev = getDay(day);
          dayAgg.set(day, {
            ...prev,
            damaged: round2(prev.damaged + (Number(d.totalCostLoss) || 0)),
          });
        }
        for (const t of periodTreasuryList) {
          const day = localDay(new Date(t.created_at));
          const prev = getDay(day);
          dayAgg.set(day, {
            ...prev,
            feeProfit: round2(prev.feeProfit + (Number(t.fee) || 0)),
          });
        }

        const dailySeries: DailyPoint[] = daysList.map((day) => {
          const row = getDay(day);
          const dayNetSales = calculatePeriodNetSales(row.sales, row.refunds);
          return {
            date: day,
            label: shortDayLabel(day),
            sales: dayNetSales,
            profit: round2(dayNetSales - row.cost - row.expenses - row.damaged + row.feeProfit),
            count: row.count,
          };
        });

        // Cashier performance grouped by actual cashier_name on each invoice
        const cashierMap = new Map<string, CashierPerformanceRow>();
        for (const inv of periodInvoices) {
          const name = (inv.sale.cashier_name || mockUser.fullName || "كاشير").trim();
          const key = name.toLowerCase();
          const prev = cashierMap.get(key) ?? {
            cashierId: key,
            cashierName: name,
            invoiceCount: 0,
            totalSales: 0,
          };
          cashierMap.set(key, {
            ...prev,
            invoiceCount: prev.invoiceCount + 1,
            totalSales: round2(prev.totalSales + Number(inv.sale.total)),
          });
        }
        for (const s of legacySales) {
          const name = (mockUser.fullName || "كاشير").trim();
          const key = name.toLowerCase();
          const prev = cashierMap.get(key) ?? {
            cashierId: key,
            cashierName: name,
            invoiceCount: 0,
            totalSales: 0,
          };
          cashierMap.set(key, {
            ...prev,
            invoiceCount: prev.invoiceCount + 1,
            totalSales: round2(prev.totalSales + Number(s.total)),
          });
        }
        const cashierPerformance = Array.from(cashierMap.values()).sort(
          (a, b) => b.totalSales - a.totalSales,
        );

        // Top products sorted by actual revenue
        const topProducts = Array.from(productAgg.values())
          .sort((a, b) => b.revenue - a.revenue)
          .slice(0, 10);

        const recentInvoices: RecentInvoiceRow[] = [
          ...periodInvoices.map((inv) => ({
            id: inv.sale.id,
            invoice_no: inv.sale.invoice_no,
            created_at: inv.sale.created_at,
            payment_method: inv.sale.payment_method,
            total: Number(inv.sale.total),
            cashier_name: inv.sale.cashier_name || mockUser.fullName,
          })),
          ...legacySales.map((s) => ({
            id: s.id,
            invoice_no: s.invoice_no,
            created_at: s.created_at,
            payment_method: s.payment_method,
            total: Number(s.total),
            cashier_name: mockUser.fullName,
          })),
        ]
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .slice(0, 6);

        return {
          costBasis: "stored_sale_cost_with_legacy_fallback",
          grossSales: round2(subtotalSum + productDiscounts),
          discounts,
          productDiscounts,
          refunds,
          netSales,
          estimatedCost,
          netProfit,
          profitMargin,
          invoiceCount,
          averageOrderValue,
          paymentBreakdown,
          dailySeries,
          topProducts,
          cashierPerformance,
          recentInvoices,
        };
      }

      // Live Supabase data
      const [salesRes, returnsRes, productsRes, profilesRes] = await Promise.all([
        supabase
          .from("sales")
          .select("id,invoice_no,created_at,payment_method,subtotal,discount,total,cashier_id")
          .gte("created_at", fromIso)
          .lt("created_at", toIso)
          .order("created_at", { ascending: false }),
        supabase
          .from("sale_returns")
          .select("total,created_at")
          .gte("created_at", fromIso)
          .lt("created_at", toIso),
        supabase.from("products").select("id,cost,price"),
        supabase.from("profiles").select("id,full_name"),
      ]);

      if (salesRes.error) throw salesRes.error;
      if (returnsRes.error) throw returnsRes.error;
      if (productsRes.error) throw productsRes.error;
      if (profilesRes.error) throw profilesRes.error;

      const sales = salesRes.data ?? [];
      const returns = returnsRes.data ?? [];
      const costByProduct = new Map<string, number>(
        (productsRes.data ?? []).map((p) => [p.id, Number(p.cost ?? 0)]),
      );
      const nameByProfile = new Map<string, string>(
        (profilesRes.data ?? []).map((p) => [p.id, p.full_name]),
      );

      // Fetch sale items for the matched sales
      const saleIds = sales.map((s) => s.id);
      let saleItems: {
        sale_id: string;
        product_id: string | null;
        product_name: string;
        quantity: number;
        line_total: number;
      }[] = [];

      if (saleIds.length > 0) {
        const itemsRes = await supabase
          .from("sale_items")
          .select("sale_id,product_id,product_name,quantity,line_total")
          .in("sale_id", saleIds.slice(0, 500));
        if (itemsRes.error) throw itemsRes.error;
        saleItems = (itemsRes.data ?? []).map((i) => ({
          sale_id: i.sale_id,
          product_id: i.product_id,
          product_name: i.product_name,
          quantity: Number(i.quantity),
          line_total: Number(i.line_total),
        }));
      }

      const grossSales = round2(sales.reduce((acc, s) => acc + Number(s.subtotal), 0));
      const discounts = round2(sales.reduce((acc, s) => acc + Number(s.discount), 0));
      const refunds = round2(returns.reduce((acc, r) => acc + Number(r.total), 0));
      const totalCollected = round2(sales.reduce((acc, s) => acc + Number(s.total), 0));
      const netSales = calculatePeriodNetSales(totalCollected, refunds);

      // Compute COGS from sale items
      let totalCost = 0;
      const costBySale = new Map<string, number>();
      const productAgg = new Map<string, TopProductRow>();

      for (const item of saleItems) {
        const unitCost = item.product_id ? (costByProduct.get(item.product_id) ?? 0) : 0;
        const itemCost = round2(unitCost * item.quantity);
        totalCost += itemCost;
        costBySale.set(item.sale_id, round2((costBySale.get(item.sale_id) ?? 0) + itemCost));

        const key = item.product_id ?? item.product_name;
        const prev = productAgg.get(key) ?? {
          productId: key,
          name: item.product_name,
          quantity: 0,
          revenue: 0,
          cost: 0,
          profit: 0,
        };
        const revenue = round2(prev.revenue + item.line_total);
        const cost = round2(prev.cost + itemCost);
        productAgg.set(key, {
          ...prev,
          quantity: round2(prev.quantity + item.quantity),
          revenue,
          cost,
          profit: round2(revenue - cost),
        });
      }

      const estimatedCost = round2(totalCost);
      const netProfit = round2(netSales - estimatedCost);
      const profitMargin = netSales > 0 ? round2((netProfit / netSales) * 100) : 0;
      const invoiceCount = sales.length;
      const averageOrderValue = invoiceCount > 0 ? round2(totalCollected / invoiceCount) : 0;

      // Payment breakdown
      const paymentBreakdown: PaymentBreakdownRow[] = PAYMENT_METHODS.map((m) => {
        const matching = sales.filter((s) => s.payment_method === m);
        const amount = round2(matching.reduce((acc, s) => acc + Number(s.total), 0));
        const methodCost = round2(
          matching.reduce((acc, s) => acc + (costBySale.get(s.id) ?? 0), 0),
        );
        return {
          method: m,
          label: PAYMENT_LABELS[m],
          amount,
          profit: round2(amount - methodCost),
          count: matching.length,
          percent: totalCollected > 0 ? round2((amount / totalCollected) * 100) : 0,
        };
      });

      // Daily series
      const dayAgg = new Map<string, { sales: number; cost: number; count: number }>();
      for (const s of sales) {
        const day = localDay(new Date(s.created_at));
        const prev = dayAgg.get(day) ?? { sales: 0, cost: 0, count: 0 };
        dayAgg.set(day, {
          sales: round2(prev.sales + Number(s.total)),
          cost: round2(prev.cost + (costBySale.get(s.id) ?? 0)),
          count: prev.count + 1,
        });
      }
      const dailySeries: DailyPoint[] = daysList.map((day) => {
        const row = dayAgg.get(day) ?? { sales: 0, cost: 0, count: 0 };
        return {
          date: day,
          label: shortDayLabel(day),
          sales: row.sales,
          profit: round2(row.sales - row.cost),
          count: row.count,
        };
      });

      // Top products
      const topProducts = Array.from(productAgg.values())
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, 10);

      // Cashier performance
      const cashierMap = new Map<string, CashierPerformanceRow>();
      for (const s of sales) {
        const prev = cashierMap.get(s.cashier_id) ?? {
          cashierId: s.cashier_id,
          cashierName: nameByProfile.get(s.cashier_id) ?? "كاشير",
          invoiceCount: 0,
          totalSales: 0,
        };
        cashierMap.set(s.cashier_id, {
          ...prev,
          invoiceCount: prev.invoiceCount + 1,
          totalSales: round2(prev.totalSales + Number(s.total)),
        });
      }
      const cashierPerformance = Array.from(cashierMap.values()).sort(
        (a, b) => b.totalSales - a.totalSales,
      );

      const recentInvoices: RecentInvoiceRow[] = sales.slice(0, 6).map((s) => ({
        id: s.id,
        invoice_no: s.invoice_no,
        created_at: s.created_at,
        payment_method: s.payment_method as PaymentMethod,
        total: Number(s.total),
        cashier_name: nameByProfile.get(s.cashier_id) ?? "كاشير",
      }));

      const productDiscounts = round2(
        getProductDiscountLogs()
          .filter((l) => l.created_at >= fromIso && l.created_at < toIso)
          .reduce((acc, l) => acc + l.discountAmount, 0),
      );

      return {
        costBasis: "current_product_cost",
        grossSales: round2(grossSales + productDiscounts),
        discounts,
        productDiscounts,
        refunds,
        netSales,
        estimatedCost,
        netProfit,
        profitMargin,
        invoiceCount,
        averageOrderValue,
        paymentBreakdown,
        dailySeries,
        topProducts,
        cashierPerformance,
        recentInvoices,
      };
    },
    staleTime: 2 * 60 * 1000,
  });

export function exportReportToCsv(data: FinancialReportData, range: DateRange): void {
  const rows: string[][] = [
    ["التقرير المالي الشامل", `من ${range.from} إلى ${range.to}`],
    [],
    ["المؤشر المالي", "القيمة"],
    ["إجمالي المبيعات قبل الخصم", String(data.grossSales)],
    ["إجمالي الخصومات", String(data.discounts)],
    ["إجمالي المرتجعات", String(data.refunds)],
    ["صافي المبيعات", String(data.netSales)],
    [
      "أساس التكلفة",
      data.costBasis === "current_product_cost"
        ? "تكلفة المنتج الحالية وقت إعداد التقرير وليست التكلفة المحفوظة وقت البيع"
        : "تكلفة الفاتورة المحفوظة عند توفرها؛ قد تستخدم تكلفة المنتج الحالية للفواتير القديمة",
    ],
    ["التكلفة التقديرية للبضاعة", String(data.estimatedCost)],
    ["صافي الربح التقديري", String(data.netProfit)],
    ["هامش الربح (%)", `${data.profitMargin}%`],
    ["عدد الفواتير", String(data.invoiceCount)],
    ["متوسط قيمة الفاتورة", String(data.averageOrderValue)],
    [],
    ["توزيع طرق الدفع", "عدد الفواتير", "الإجمالي", "النسبة %"],
    ...data.paymentBreakdown.map((p) => [
      p.label,
      String(p.count),
      String(p.amount),
      `${p.percent}%`,
    ]),
    [],
    ["أفضل المنتجات", "الكمية المباعة", "الإيراد", "التكلفة", "صافي الربح"],
    ...data.topProducts.map((p) => [
      p.name,
      String(p.quantity),
      String(p.revenue),
      String(p.cost),
      String(p.profit),
    ]),
  ];

  const csvContent =
    "\uFEFF" + rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n");
  const fileName = `التقرير-المالي-${range.from}-إلى-${range.to}.csv`;
  void saveExportedFile(fileName, csvContent, "text/csv;charset=utf-8;", false);
}
