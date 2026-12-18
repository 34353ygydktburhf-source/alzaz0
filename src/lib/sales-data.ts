import { queryOptions } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { getStoredMockUser } from "@/lib/mock-auth";
import { hasRolePermission } from "@/lib/permissions";
import {
  addMockCustomerPayment,
  addMockReturn,
  createMockPurchase,
  getAllMockSales,
  getMockCustomerPayments,
  getMockCustomers,
  getMockExpenses,
  getMockInvoiceByNo,
  getMockInvoices,
  getMockReturns,
  getMockSupplierPayments,
  getMockSupplierPurchases,
  getMockSuppliers,
  recordMockSupplierPayment,
  upsertMockCustomer,
  upsertMockSupplier,
} from "@/lib/mock-data";
import { asReceivedPaymentMethod, toSupabasePaymentMethod, type PaymentMethod } from "@/lib/pos";

const num = (v: unknown) => Number(v ?? 0);

/* ================================================================ Invoices */

export interface InvoiceRow {
  id: string;
  invoice_no: number;
  created_at: string;
  payment_method: PaymentMethod;
  subtotal: number;
  discount: number;
  total: number;
  refunded: number;
  cashier_id: string;
  cashier_name: string;
  customer_name: string | null;
  customer_phone: string | null;
}

export interface DateRange {
  from: string; // yyyy-mm-dd, local
  to: string; // yyyy-mm-dd, inclusive
}

export function localDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function defaultInvoiceRange(): DateRange {
  const to = new Date();
  const from = new Date();
  from.setDate(from.getDate() - 29);
  return { from: localDay(from), to: localDay(to) };
}

function dayStartIso(day: string, offsetDays = 0): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + offsetDays).toISOString();
}

/** Invoices in a date range (own invoices for cashiers, all for managers and admins). */
export const invoicesQuery = (range: DateRange, viewerId?: string) =>
  queryOptions({
    queryKey: ["invoices", range.from, range.to, viewerId ?? "anonymous"],
    queryFn: async (): Promise<InvoiceRow[]> => {
      const mockUser = getStoredMockUser();
      if (mockUser) {
        const canViewAll = hasRolePermission(
          mockUser.role === "admin"
            ? ["admin"]
            : mockUser.role === "manager"
              ? ["manager"]
              : ["cashier"],
          "all_invoices",
        );
        const fromIso = dayStartIso(range.from);
        const toIso = dayStartIso(range.to, 1);
        const inRange = (createdAt: string) => createdAt >= fromIso && createdAt < toIso;
        const fullInvoices = getMockInvoices().filter(
          (invoice) =>
            inRange(invoice.sale.created_at) &&
            (canViewAll || invoice.sale.cashier_id === mockUser.id),
        );
        const fullById = new Set(fullInvoices.map((invoice) => invoice.sale.id));
        const sales = getAllMockSales().filter(
          (sale) => inRange(sale.created_at) && (canViewAll || sale.cashier_id === mockUser.id),
        );
        const rows: InvoiceRow[] = fullInvoices.map((d) => ({
          id: d.sale.id,
          invoice_no: d.sale.invoice_no,
          created_at: d.sale.created_at,
          payment_method: d.sale.payment_method,
          subtotal: d.sale.subtotal,
          discount: d.sale.discount,
          total: d.sale.total,
          refunded: d.refunded,
          cashier_id: d.sale.cashier_id ?? "",
          cashier_name: d.sale.cashier_name || "الكاشير",
          customer_name: d.sale.customer_name || "عميل نقدي",
          customer_phone: d.sale.customer_phone,
        }));
        for (const sale of sales) {
          if (!fullById.has(sale.id)) {
            rows.push({
              id: sale.id,
              invoice_no: sale.invoice_no,
              created_at: sale.created_at,
              payment_method: sale.payment_method,
              subtotal: sale.total,
              discount: 0,
              total: sale.total,
              refunded: 0,
              cashier_id: sale.cashier_id ?? "",
              cashier_name: "الكاشير",
              customer_name: "عميل نقدي",
              customer_phone: null,
            });
          }
        }
        return rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
      }

      const { data: userData } = await supabase.auth.getUser();
      const user = userData.user;
      if (!user) return [];
      const { data: roleRows } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user.id);
      const roles = (roleRows ?? []).map((row) => row.role);
      const canViewAll = hasRolePermission(roles, "all_invoices");

      let query = supabase
        .from("sales")
        .select(
          "id,invoice_no,created_at,payment_method,subtotal,discount,total,cashier_id,cashier:profiles!sales_cashier_id_fkey(full_name),customer:customers!sales_customer_id_fkey(name,phone),sale_returns(total)",
        )
        .gte("created_at", dayStartIso(range.from))
        .lt("created_at", dayStartIso(range.to, 1))
        .order("created_at", { ascending: false })
        .limit(1000);
      if (!canViewAll) query = query.eq("cashier_id", user.id);

      const { data, error } = await query;
      if (error) throw error;
      return data.map((sale) => ({
        id: sale.id,
        invoice_no: Number(sale.invoice_no),
        created_at: sale.created_at,
        payment_method: sale.payment_method,
        subtotal: num(sale.subtotal),
        discount: num(sale.discount),
        total: num(sale.total),
        refunded: (sale.sale_returns ?? []).reduce((sum, row) => sum + num(row.total), 0),
        cashier_id: sale.cashier_id,
        cashier_name: sale.cashier?.full_name ?? "",
        customer_name: sale.customer?.name ?? null,
        customer_phone: sale.customer?.phone ?? null,
      }));
    },
    staleTime: 0,
  });

export interface InvoiceItem {
  id: string;
  product_id: string | null;
  product_name: string;
  unit: string;
  unit_price: number;
  unit_cost?: number;
  batch_id?: string | null;
  quantity: number;
  line_total: number;
  returned_quantity: number;
}

export interface InvoiceReturn {
  id: string;
  return_no: number;
  created_at: string;
  total: number;
  refund_method: PaymentMethod;
  reason: string;
  cashier_name: string;
  items: {
    sale_item_id?: string;
    product_name: string;
    quantity: number;
    refund_amount: number;
  }[];
}

export interface InvoiceDetails {
  sale: {
    id: string;
    invoice_no: number;
    created_at: string;
    payment_method: PaymentMethod;
    subtotal: number;
    discount: number;
    total: number;
    paid_amount: number;
    change_amount: number;
    cashier_name: string;
    cashier_id?: string;
    customer_id: string | null;
    customer_name: string | null;
    customer_phone: string | null;
  };
  items: InvoiceItem[];
  returns: InvoiceReturn[];
  refunded: number;
}

type J = Record<string, unknown>;

function parseDetails(raw: unknown): InvoiceDetails {
  const r = raw as { sale: J; items: J[]; returns: J[] };
  const s = r.sale;
  const returns = (r.returns ?? []).map((x) => ({
    id: String(x["id"]),
    return_no: num(x["return_no"]),
    created_at: String(x["created_at"]),
    total: num(x["total"]),
    refund_method: x["refund_method"] as PaymentMethod,
    reason: String(x["reason"] ?? ""),
    cashier_name: String(x["cashier_name"] ?? ""),
    items: ((x["items"] as J[]) ?? []).map((i) => ({
      sale_item_id: typeof i["sale_item_id"] === "string" ? i["sale_item_id"] : undefined,
      product_name: String(i["product_name"]),
      quantity: num(i["quantity"]),
      refund_amount: num(i["refund_amount"]),
    })),
  }));
  return {
    sale: {
      id: String(s["id"]),
      invoice_no: num(s["invoice_no"]),
      created_at: String(s["created_at"]),
      payment_method: s["payment_method"] as PaymentMethod,
      subtotal: num(s["subtotal"]),
      discount: num(s["discount"]),
      total: num(s["total"]),
      paid_amount: num(s["paid_amount"]),
      change_amount: num(s["change_amount"]),
      cashier_name: String(s["cashier_name"] ?? ""),
      cashier_id: typeof s["cashier_id"] === "string" ? s["cashier_id"] : undefined,
      customer_id: (s["customer_id"] as string | null) ?? null,
      customer_name: (s["customer_name"] as string | null) ?? null,
      customer_phone: (s["customer_phone"] as string | null) ?? null,
    },
    items: (r.items ?? []).map((i) => ({
      id: String(i["id"]),
      product_id: (i["product_id"] as string | null) ?? null,
      product_name: String(i["product_name"]),
      unit: String(i["unit"] ?? "قطعة"),
      unit_price: num(i["unit_price"]),
      quantity: num(i["quantity"]),
      line_total: num(i["line_total"]),
      returned_quantity: num(i["returned_quantity"]),
    })),
    returns,
    refunded: returns.reduce((a, x) => a + x.total, 0),
  };
}

/** Any staff member can open an invoice by number (needed for returns). */
export const invoiceDetailsQuery = (invoiceNo: number, viewerId?: string) =>
  queryOptions({
    queryKey: ["invoice", invoiceNo, viewerId ?? "anonymous"],
    queryFn: async (): Promise<InvoiceDetails> => {
      const mockUser = getStoredMockUser();
      if (mockUser) {
        const found = getMockInvoiceByNo(invoiceNo);
        const canViewAll = hasRolePermission(
          mockUser.role === "admin"
            ? ["admin"]
            : mockUser.role === "manager"
              ? ["manager"]
              : ["cashier"],
          "all_invoices",
        );
        if (!found || (!canViewAll && found.sale.cashier_id !== mockUser.id)) {
          throw new Error(`لم يتم العثور على فاتورة رقم ${invoiceNo}`);
        }
        return found;
      }
      const { data: userData } = await supabase.auth.getUser();
      const user = userData.user;
      if (!user) throw new Error("يجب تسجيل الدخول لعرض الفاتورة.");

      const { data: roleRows } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user.id);
      const roles = (roleRows ?? []).map((row) => row.role);
      const canViewAll = hasRolePermission(roles, "all_invoices");

      const { data: sale, error: saleError } = await supabase
        .from("sales")
        .select("cashier_id")
        .eq("invoice_no", invoiceNo)
        .maybeSingle();
      if (saleError) throw saleError;
      if (!sale || (!canViewAll && sale.cashier_id !== user.id)) {
        throw new Error(`لم يتم العثور على فاتورة رقم ${invoiceNo}`);
      }

      const { data, error } = await supabase.rpc("invoice_details", { p_invoice_no: invoiceNo });
      if (error) throw error;
      return parseDetails(data);
    },
    retry: false,
  });

/* ================================================================ Returns */

export interface ReturnResult {
  return_id: string;
  return_no: number;
  invoice_no: number;
  total: number;
  refund_method: PaymentMethod;
}

export async function createReturn(
  saleId: string,
  items: { sale_item_id: string; quantity: number }[],
  reason: string,
): Promise<ReturnResult> {
  const mockUser = getStoredMockUser();
  if (mockUser) {
    return addMockReturn(saleId, items, reason, mockUser.fullName);
  }
  const { data, error } = await supabase.rpc("create_return", {
    p_sale_id: saleId,
    p_items: items,
    p_reason: reason,
  });
  if (error) throw error;
  const r = data as J;
  return {
    return_id: String(r["return_id"]),
    return_no: num(r["return_no"]),
    invoice_no: num(r["invoice_no"]),
    total: num(r["total"]),
    refund_method: r["refund_method"] as PaymentMethod,
  };
}

export interface ReturnRow {
  id: string;
  return_no: number;
  invoice_no: number | null;
  created_at: string;
  total: number;
  refund_method: PaymentMethod;
  reason: string;
  cashier_name: string;
}

export const recentReturnsQuery = queryOptions({
  queryKey: ["returns", "recent"],
  queryFn: async (): Promise<ReturnRow[]> => {
    if (getStoredMockUser()) {
      return getMockReturns();
    }
    const { data, error } = await supabase
      .from("sale_returns")
      .select(
        "id,return_no,invoice_no,created_at,total,refund_method,reason,cashier:profiles!sale_returns_cashier_id_fkey(full_name)",
      )
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw error;
    return data.map((r) => ({
      id: r.id,
      return_no: Number(r.return_no),
      invoice_no: r.invoice_no === null ? null : Number(r.invoice_no),
      created_at: r.created_at,
      total: num(r.total),
      refund_method: r.refund_method,
      reason: r.reason,
      cashier_name: r.cashier?.full_name ?? "",
    }));
  },
  staleTime: 5 * 60 * 1000,
});

/** Cash refunds and cash collections in a shift, for the drawer total. */
export const shiftCashMovesQuery = (shiftId: string) =>
  queryOptions({
    queryKey: ["pos-shift", shiftId, "cash-moves"],
    queryFn: async () => {
      const mockUser = getStoredMockUser();
      if (mockUser) {
        let openedMs = 0;
        try {
          const rawShift = localStorage.getItem(`liv:mock-shift-${mockUser.id}`);
          const parsed = rawShift ? (JSON.parse(rawShift) as { opened_at?: string }) : null;
          openedMs = parsed?.opened_at ? new Date(parsed.opened_at).getTime() : 0;
        } catch {
          openedMs = 0;
        }
        const inShift = (iso?: string) =>
          !openedMs || (iso ? new Date(iso).getTime() >= openedMs : false);
        const cashRefunds = getMockReturns()
          .filter((r) => r.refund_method === "cash" && inShift(r.created_at))
          .reduce((a, r) => a + r.total, 0);
        const custCollections = getMockCustomerPayments()
          .filter((p) => p.method === "cash" && inShift(p.created_at))
          .reduce((a, p) => a + p.amount, 0);
        const cashDeposits = getMockExpenses()
          .filter((e) => e.kind === "deposit" && e.method === "cash" && inShift(e.created_at))
          .reduce((a, e) => a + e.amount, 0);
        const cashExpenses = getMockExpenses()
          .filter((e) => e.kind === "expense" && e.method === "cash" && inShift(e.created_at))
          .reduce((a, e) => a + e.amount, 0);
        const cashSupplierPayments = getMockSupplierPayments()
          .filter((p) => p.method === "cash" && inShift(p.created_at))
          .reduce((a, p) => a + Number(p.amount), 0);
        return {
          cashRefunds: cashRefunds + cashExpenses + cashSupplierPayments,
          cashCollections: custCollections + cashDeposits,
          onlyCashRefunds: cashRefunds,
          cashExpenses: cashExpenses + cashSupplierPayments,
          onlyCashCollections: custCollections,
          cashDeposits,
        };
      }
      const [ret, pay] = await Promise.all([
        supabase
          .from("sale_returns")
          .select("total")
          .eq("shift_id", shiftId)
          .eq("refund_method", "cash"),
        supabase
          .from("customer_payments")
          .select("amount")
          .eq("shift_id", shiftId)
          .eq("method", "cash"),
      ]);
      if (ret.error) throw ret.error;
      if (pay.error) throw pay.error;
      const onlyCashRefunds = ret.data.reduce((a, r) => a + num(r.total), 0);
      const onlyCashCollections = pay.data.reduce((a, r) => a + num(r.amount), 0);
      return {
        cashRefunds: onlyCashRefunds,
        cashCollections: onlyCashCollections,
        onlyCashRefunds,
        cashExpenses: 0,
        onlyCashCollections,
        cashDeposits: 0,
      };
    },
    staleTime: 5 * 60 * 1000,
  });

/* ================================================================ Customers */

export interface CustomerSummary {
  id: string;
  name: string;
  phone: string | null;
  address: string;
  notes: string;
  created_at: string;
  purchases_count: number;
  purchases_total: number;
  balance: number;
  last_purchase_at: string | null;
}

export const customerSummariesQuery = queryOptions({
  queryKey: ["customers", "summaries"],
  queryFn: async (): Promise<CustomerSummary[]> => {
    if (getStoredMockUser()) {
      const invoices = getMockInvoices();
      const payments = getMockCustomerPayments();
      return getMockCustomers().map((c) => {
        const custInvoices = invoices.filter((i) => i.sale.customer_id === c.id);
        const creditTotal = custInvoices
          .filter((i) => i.sale.payment_method === "credit")
          .reduce((a, i) => a + Math.max(0, i.sale.total - i.refunded), 0);
        const paidTotal = payments
          .filter((p) => p.customer_id === c.id)
          .reduce((a, p) => a + p.amount, 0);
        const purchasesTotal = custInvoices.reduce((a, i) => a + i.sale.total, 0);
        return {
          id: c.id,
          name: c.name,
          phone: c.phone,
          address: "القاهرة، مصر",
          notes: "",
          created_at: new Date().toISOString(),
          purchases_count: custInvoices.length,
          purchases_total: purchasesTotal,
          balance: Math.max(0, creditTotal - paidTotal),
          last_purchase_at: custInvoices[0]?.sale.created_at ?? null,
        };
      });
    }
    const [c, s] = await Promise.all([
      supabase.from("customers").select("id,name,phone,address,notes,created_at").order("name"),
      supabase.rpc("customer_summaries"),
    ]);
    if (c.error) throw c.error;
    if (s.error) throw s.error;
    const byId = new Map(s.data.map((r) => [r.customer_id, r]));
    return c.data.map((x) => {
      const r = byId.get(x.id);
      return {
        ...x,
        purchases_count: num(r?.purchases_count),
        purchases_total: num(r?.purchases_total),
        balance: num(r?.balance),
        last_purchase_at: r?.last_purchase_at ?? null,
      };
    });
  },
  staleTime: 5 * 60 * 1000,
});

export interface ActivityEntry {
  kind: "sale" | "return" | "payment";
  no: number;
  invoice_no?: number;
  created_at: string;
  amount: number;
  method: PaymentMethod;
  note?: string;
}

export const customerActivityQuery = (customerId: string) =>
  queryOptions({
    queryKey: ["customers", customerId, "activity"],
    queryFn: async (): Promise<ActivityEntry[]> => {
      if (getStoredMockUser()) {
        const entries: ActivityEntry[] = [];
        for (const inv of getMockInvoices().filter((i) => i.sale.customer_id === customerId)) {
          entries.push({
            kind: "sale",
            no: inv.sale.invoice_no,
            invoice_no: inv.sale.invoice_no,
            created_at: inv.sale.created_at,
            amount: inv.sale.total,
            method: inv.sale.payment_method,
          });
          for (const ret of inv.returns) {
            entries.push({
              kind: "return",
              no: ret.return_no,
              invoice_no: inv.sale.invoice_no,
              created_at: ret.created_at,
              amount: ret.total,
              method: ret.refund_method,
              note: ret.reason,
            });
          }
        }
        for (const p of getMockCustomerPayments().filter((x) => x.customer_id === customerId)) {
          entries.push({
            kind: "payment",
            no: p.payment_no,
            created_at: p.created_at,
            amount: p.amount,
            method: p.method,
            note: p.note,
          });
        }
        return entries.sort((a, b) => b.created_at.localeCompare(a.created_at));
      }
      const { data, error } = await supabase.rpc("customer_activity", {
        p_customer_id: customerId,
      });
      if (error) throw error;
      return ((data as J[]) ?? []).map((e) => ({
        kind: e["kind"] as ActivityEntry["kind"],
        no: num(e["no"]),
        ...(e["invoice_no"] != null ? { invoice_no: num(e["invoice_no"]) } : {}),
        created_at: String(e["created_at"]),
        amount: num(e["amount"]),
        method: e["method"] as PaymentMethod,
        ...(e["note"] ? { note: String(e["note"]) } : {}),
      }));
    },
  });

export async function saveCustomer(
  id: string | null,
  input: { name: string; phone: string; address: string; notes: string },
): Promise<string | undefined> {
  const row = {
    name: input.name.trim(),
    phone: input.phone.trim() || null,
    address: input.address.trim(),
    notes: input.notes.trim(),
  };
  if (!row.name) throw new Error("اسم العميل مطلوب");
  if (getStoredMockUser()) {
    const saved = upsertMockCustomer(id, { name: row.name, phone: row.phone });
    return saved?.id;
  }
  const res = id
    ? await supabase.from("customers").update(row).eq("id", id).select("id")
    : await supabase.from("customers").insert(row).select("id");
  if (res.error) throw res.error;
  if (!res.data.length) throw new Error("ليست لديك صلاحية لهذا الإجراء");
  return res.data[0]?.id;
}

export async function collectCustomerPayment(
  customerId: string,
  amount: number,
  method: PaymentMethod,
  note: string,
) {
  const receivedMethod = asReceivedPaymentMethod(method);
  if (getStoredMockUser()) {
    const res = addMockCustomerPayment(customerId, amount, receivedMethod, note);
    return { payment_no: res.payment_no, amount, balance: res.balance };
  }
  const rpcMethod = toSupabasePaymentMethod(receivedMethod);
  const { data, error } = await supabase.rpc("collect_customer_payment", {
    p_customer_id: customerId,
    p_amount: amount,
    p_method: rpcMethod,
    p_note: note,
  });
  if (error) throw error;
  const r = data as J;
  return { payment_no: num(r["payment_no"]), amount: num(r["amount"]), balance: num(r["balance"]) };
}

/* ================================================================ Suppliers */

export interface SupplierSummary {
  id: string;
  name: string;
  company: string;
  phone: string | null;
  notes: string;
  is_active: boolean;
  purchases_count: number;
  purchases_total: number;
  paid_total: number;
  balance: number;
  last_purchase_at: string | null;
}

export const supplierSummariesQuery = queryOptions({
  queryKey: ["suppliers", "summaries"],
  queryFn: async (): Promise<SupplierSummary[]> => {
    if (getStoredMockUser()) {
      return getMockSuppliers();
    }
    const [sp, s] = await Promise.all([
      supabase.from("suppliers").select("id,name,company,phone,notes,is_active").order("name"),
      supabase.rpc("supplier_summaries"),
    ]);
    if (sp.error) throw sp.error;
    if (s.error) throw s.error;
    const byId = new Map(s.data.map((r) => [r.supplier_id, r]));
    return sp.data.map((x) => {
      const r = byId.get(x.id);
      return {
        ...x,
        purchases_count: num(r?.purchases_count),
        purchases_total: num(r?.purchases_total),
        paid_total: num(r?.paid_total),
        balance: num(r?.balance),
        last_purchase_at: r?.last_purchase_at ?? null,
      };
    });
  },
  staleTime: 5 * 60 * 1000,
});

export interface PurchaseRow {
  id: string;
  purchase_no: number;
  supplier_ref: string;
  invoice_date: string;
  total: number;
  notes: string;
  items: {
    product_name: string;
    unit: string;
    quantity: number;
    unit_cost: number;
    line_total: number;
  }[];
}

export interface SupplierPaymentRow {
  id: string;
  payment_no: number;
  created_at: string;
  method: PaymentMethod;
  amount: number;
  note: string;
}

export const supplierLedgerQuery = (supplierId: string) =>
  queryOptions({
    queryKey: ["suppliers", supplierId, "ledger"],
    queryFn: async () => {
      if (getStoredMockUser()) {
        const purchases: PurchaseRow[] = getMockSupplierPurchases(supplierId).map((p) => ({
          id: p.id,
          purchase_no: p.purchase_no,
          supplier_ref: p.supplier_ref,
          invoice_date: p.invoice_date,
          total: p.total,
          notes: p.notes,
          items: p.items,
        }));
        const payments: SupplierPaymentRow[] = getMockSupplierPayments(supplierId).map((p) => ({
          id: p.id,
          payment_no: p.payment_no,
          created_at: p.created_at,
          method: p.method,
          amount: p.amount,
          note: p.note,
        }));
        return { purchases, payments };
      }
      const [pu, pa] = await Promise.all([
        supabase
          .from("purchase_invoices")
          .select(
            "id,purchase_no,supplier_ref,invoice_date,total,notes,purchase_items(product_name,unit,quantity,unit_cost,line_total)",
          )
          .eq("supplier_id", supplierId)
          .order("created_at", { ascending: false }),
        supabase
          .from("supplier_payments")
          .select("id,payment_no,created_at,method,amount,note")
          .eq("supplier_id", supplierId)
          .order("created_at", { ascending: false }),
      ]);
      if (pu.error) throw pu.error;
      if (pa.error) throw pa.error;
      const purchases: PurchaseRow[] = pu.data.map((p) => ({
        id: p.id,
        purchase_no: Number(p.purchase_no),
        supplier_ref: p.supplier_ref,
        invoice_date: p.invoice_date,
        total: num(p.total),
        notes: p.notes,
        items: (p.purchase_items ?? []).map((i) => ({
          product_name: i.product_name,
          unit: i.unit,
          quantity: num(i.quantity),
          unit_cost: num(i.unit_cost),
          line_total: num(i.line_total),
        })),
      }));
      const payments: SupplierPaymentRow[] = pa.data.map((p) => ({
        id: p.id,
        payment_no: Number(p.payment_no),
        created_at: p.created_at,
        method: p.method,
        amount: num(p.amount),
        note: p.note,
      }));
      return { purchases, payments };
    },
  });

export async function saveSupplier(
  id: string | null,
  input: { name: string; company: string; phone: string; notes: string; is_active: boolean },
) {
  const row = {
    name: input.name.trim(),
    company: input.company.trim(),
    phone: input.phone.trim() || null,
    notes: input.notes.trim(),
    is_active: input.is_active,
  };
  if (!row.name) throw new Error("اسم المورد مطلوب");
  if (getStoredMockUser()) {
    upsertMockSupplier(id, row);
    return;
  }
  const res = id
    ? await supabase.from("suppliers").update(row).eq("id", id).select("id")
    : await supabase.from("suppliers").insert(row).select("id");
  if (res.error) throw res.error;
  if (!res.data.length) throw new Error("ليست لديك صلاحية لهذا الإجراء");
}

export async function createPurchase(input: {
  supplierId: string;
  items: { product_id: string; quantity: number; unit_cost: number }[];
  paid: number;
  method: PaymentMethod;
  supplierRef: string;
  invoiceDate: string;
  notes: string;
}) {
  if (input.paid > 0) asReceivedPaymentMethod(input.method);
  if (getStoredMockUser()) {
    return createMockPurchase({ ...input });
  }
  const rpcMethod = toSupabasePaymentMethod(input.method);
  const { data, error } = await supabase.rpc("create_purchase", {
    p_supplier_id: input.supplierId,
    p_items: input.items,
    p_paid: input.paid,
    p_method: rpcMethod,
    p_supplier_ref: input.supplierRef,
    p_invoice_date: input.invoiceDate,
    p_notes: input.notes,
  });
  if (error) throw error;
  const r = data as J;
  return {
    purchase_no: num(r["purchase_no"]),
    total: num(r["total"]),
    remaining: num(r["remaining"]),
  };
}

export async function recordSupplierPayment(
  supplierId: string,
  amount: number,
  method: PaymentMethod,
  note: string,
) {
  const receivedMethod = asReceivedPaymentMethod(method);
  if (getStoredMockUser()) {
    return recordMockSupplierPayment(supplierId, amount, receivedMethod, note);
  }
  const rpcMethod = toSupabasePaymentMethod(receivedMethod);
  const { data, error } = await supabase.rpc("record_supplier_payment", {
    p_supplier_id: supplierId,
    p_amount: amount,
    p_method: rpcMethod,
    p_note: note,
  });
  if (error) throw error;
  const r = data as J;
  return { payment_no: num(r["payment_no"]), balance: num(r["balance"]) };
}
