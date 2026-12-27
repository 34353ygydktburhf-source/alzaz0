import { round2 } from "@/lib/pos";
import {
  addMockExpense,
  deleteMockExpense,
  getMockExpenses,
  type ExpenseRecord,
} from "@/lib/mock-data";
import { isDesktopApp, syncSnapshotToDesktopDisk } from "@/lib/desktop-bridge";

export type TreasuryAccount = "cash" | "wallet" | "machine";

export type TreasuryEventKind =
  | "wallet_withdraw" // Client sends wallet -> we give cash (wallet +, cash -)
  | "wallet_deposit"  // We send wallet -> client gives cash (wallet -, cash + amount + fee)
  | "machine_tx"      // Machine payment (machine - amount, cash + amount + fee)
  | "expense"         // Expense deducted from chosen account
  | "deposit"         // Deposit added to chosen account
  | "withdraw"        // Direct withdrawal from chosen account
  | "fund_machine";   // Move cash from drawer -> machine balance

export interface CommissionTier {
  id: string;
  minAmount: number;
  maxAmount: number;
  fee: number;
}

export interface MachineServiceDef {
  id: string;
  label: string;
  shortDesc: string;
}

export const MACHINE_SERVICES: MachineServiceDef[] = [
  { id: "airtime", label: "شحن رصيد", shortDesc: "فودافون / أورنج / اتصالات / WE" },
  { id: "recharge_cards", label: "كروت شحن", shortDesc: "كروت فكة وشحن مباشر" },
  { id: "internet", label: "باقات نت / واي فاي", shortDesc: "تجديد ADSL وباقات موبايل" },
  { id: "electricity", label: "فاتورة كهرباء", shortDesc: "كروت وشحن عدادات وفواتير" },
  { id: "water_gas", label: "مياه / غاز", shortDesc: "دفع فواتير المرافق" },
  { id: "landline", label: "تليفون أرضي", shortDesc: "فواتير المصرية للاتصالات" },
  { id: "installments", label: "أقساط / أخرى", shortDesc: "تذاكر، مصاريف، مدفوعات عامة" },
];

export interface TreasuryEvent {
  id: string;
  receiptNo?: string;
  shiftId: string;
  kind: TreasuryEventKind;
  source: TreasuryAccount;
  amount: number;
  fee: number;
  serviceType?: string;
  cashierName?: string;
  note: string;
  created_at: string;
  voided_at?: string;
  voided_by?: string;
  void_reason?: string;
}

export interface TreasuryBalances {
  cash: number;
  wallet: number;
  machine: number;
}

export type TreasuryEventDraft = Pick<TreasuryEvent, "kind" | "source" | "amount" | "fee">;

export const DEFAULT_WALLET_TIERS: CommissionTier[] = [
  { id: "w-1", minAmount: 1, maxAmount: 500, fee: 5 },
  { id: "w-2", minAmount: 501, maxAmount: 1000, fee: 10 },
  { id: "w-3", minAmount: 1001, maxAmount: 2000, fee: 15 },
  { id: "w-4", minAmount: 2001, maxAmount: 5000, fee: 25 },
  { id: "w-5", minAmount: 5001, maxAmount: 100000, fee: 50 },
];

export const DEFAULT_MACHINE_TIERS: CommissionTier[] = [
  { id: "m-1", minAmount: 1, maxAmount: 100, fee: 2 },
  { id: "m-2", minAmount: 101, maxAmount: 300, fee: 5 },
  { id: "m-3", minAmount: 301, maxAmount: 1000, fee: 10 },
  { id: "m-4", minAmount: 1001, maxAmount: 5000, fee: 20 },
  { id: "m-5", minAmount: 5001, maxAmount: 100000, fee: 35 },
];

const WALLET_TIERS_KEY = "liv:wallet-commission-tiers-v1";
const MACHINE_TIERS_KEY = "liv:machine-commission-tiers-v1";
const EVENTS_KEY = "liv:treasury-events-v1";
const RECEIPT_SEQUENCE_KEY = "liv:treasury-receipt-sequence-v1";

export const TREASURY_ACCOUNT_LABEL: Record<TreasuryAccount, string> = {
  cash: "الدرج النقدي (كاش)",
  wallet: "المحفظة الإلكترونية",
  machine: "رصيد المكنة",
};

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): boolean {
  if (typeof window === "undefined") return false;
  try {
    localStorage.setItem(key, JSON.stringify(value));
    void syncSnapshotToDesktopDisk();
    return true;
  } catch {
    return false;
  }
}

export function getWalletTiers(): CommissionTier[] {
  const saved = readJson<CommissionTier[]>(WALLET_TIERS_KEY, []);
  return Array.isArray(saved) &&
    saved.length > 0 &&
    validateCommissionTiers(saved) === null
    ? saved
    : DEFAULT_WALLET_TIERS;
}

export function saveWalletTiers(tiers: CommissionTier[]): void {
  writeJson(WALLET_TIERS_KEY, tiers);
}

export async function saveWalletTiersDurable(tiers: CommissionTier[]): Promise<void> {
  const error = validateCommissionTiers(tiers);
  if (error) throw new Error(error);
  const previous = localStorage.getItem(WALLET_TIERS_KEY);
  if (!writeJson(WALLET_TIERS_KEY, tiers)) {
    throw new Error("تعذر حفظ شرائح عمولة المحافظ في التخزين المحلي.");
  }
  if (!isDesktopApp() || (await syncSnapshotToDesktopDisk())) return;
  restoreStorageValue(WALLET_TIERS_KEY, previous);
  if (isDesktopApp() && !(await syncSnapshotToDesktopDisk())) {
    throw new Error("تعذر حفظ إعدادات العمولات أو تأكيد استعادة الإعدادات السابقة.");
  }
  throw new Error("تعذر حفظ شرائح عمولة المحافظ على القرص.");
}

export function getMachineTiers(): CommissionTier[] {
  const saved = readJson<CommissionTier[]>(MACHINE_TIERS_KEY, []);
  return Array.isArray(saved) &&
    saved.length > 0 &&
    validateCommissionTiers(saved) === null
    ? saved
    : DEFAULT_MACHINE_TIERS;
}

export function saveMachineTiers(tiers: CommissionTier[]): void {
  writeJson(MACHINE_TIERS_KEY, tiers);
}

export async function saveMachineTiersDurable(tiers: CommissionTier[]): Promise<void> {
  const error = validateCommissionTiers(tiers);
  if (error) throw new Error(error);
  const previous = localStorage.getItem(MACHINE_TIERS_KEY);
  if (!writeJson(MACHINE_TIERS_KEY, tiers)) {
    throw new Error("تعذر حفظ شرائح عمولة المكنة في التخزين المحلي.");
  }
  if (!isDesktopApp() || (await syncSnapshotToDesktopDisk())) return;
  restoreStorageValue(MACHINE_TIERS_KEY, previous);
  if (isDesktopApp() && !(await syncSnapshotToDesktopDisk())) {
    throw new Error("تعذر حفظ إعدادات المكنة أو تأكيد استعادة الإعدادات السابقة.");
  }
  throw new Error("تعذر حفظ شرائح عمولة المكنة على القرص.");
}

/** Validates that commission bands are ordered, contiguous, and have usable integer bounds. */
export function validateCommissionTiers(tiers: CommissionTier[]): string | null {
  if (!Array.isArray(tiers) || tiers.length === 0) {
    return "يجب إضافة شريحة عمولة واحدة على الأقل.";
  }

  const sorted = [...tiers].sort((left, right) => left.minAmount - right.minAmount);
  const ids = new Set<string>();
  for (let index = 0; index < sorted.length; index += 1) {
    const tier = sorted[index];
    if (!tier.id || ids.has(tier.id)) return "معرّف شريحة العمولة مكرر أو غير صالح.";
    ids.add(tier.id);

    if (
      !Number.isFinite(tier.minAmount) ||
      !Number.isFinite(tier.maxAmount) ||
      !Number.isFinite(tier.fee) ||
      !Number.isInteger(tier.minAmount) ||
      !Number.isInteger(tier.maxAmount) ||
      tier.minAmount < 1 ||
      tier.maxAmount < tier.minAmount ||
      tier.fee < 0
    ) {
      return "راجع حدود المبالغ والعمولة؛ يجب أن تكون الحدود أرقامًا صحيحة والعمولة صفرًا أو أكثر.";
    }

    if (index === 0 && tier.minAmount !== 1) {
      return "يجب أن تبدأ أول شريحة من مبلغ 1 جنيه.";
    }
    if (index > 0 && tier.minAmount !== sorted[index - 1].maxAmount + 1) {
      return "شرائح العمولات بها تداخل أو فجوة بين حدود المبالغ.";
    }
  }

  return null;
}

export function calcTierFee(amount: number, tiers: CommissionTier[]): number {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const sorted = [...tiers].sort((a, b) => a.minAmount - b.minAmount);
  const exact = sorted.find((t) => n >= t.minAmount && n <= t.maxAmount);
  if (exact) return round2(Math.max(0, Number(exact.fee) || 0));
  const last = sorted[sorted.length - 1];
  if (last && n > last.maxAmount) return round2(Math.max(0, Number(last.fee) || 0));
  return 0;
}

function receiptSequence(events: TreasuryEvent[]): number {
  const stored = Number(
    typeof window !== "undefined" ? localStorage.getItem(RECEIPT_SEQUENCE_KEY) : 0,
  ) || 0;
  const highestExisting = events.reduce((highest, event) => {
    const match = /^TX-(\d+)$/.exec(event.receiptNo ?? "");
    return Math.max(highest, match ? Number(match[1]) : 0);
  }, 0);
  return Math.max(stored, highestExisting);
}

/** Backfills receipt numbers for old records without changing their original IDs or values. */
export function getTreasuryEvents(): TreasuryEvent[] {
  const raw = readJson<TreasuryEvent[]>(EVENTS_KEY, []);
  if (!Array.isArray(raw)) return [];
  const events = raw as TreasuryEvent[];
  let sequence = receiptSequence(events);
  let changed = false;
  const assigned = new Map<string, string>();
  const chronological = [...events].sort((a, b) =>
    (a.created_at ?? "").localeCompare(b.created_at ?? ""),
  );
  for (const event of chronological) {
    if (event.receiptNo) continue;
    sequence += 1;
    assigned.set(event.id, `TX-${String(sequence).padStart(6, "0")}`);
    changed = true;
  }
  const normalized = changed
    ? events.map((event) =>
        assigned.has(event.id) ? { ...event, receiptNo: assigned.get(event.id) } : event,
      )
    : events;
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(RECEIPT_SEQUENCE_KEY, String(sequence));
      if (changed) {
        localStorage.setItem(EVENTS_KEY, JSON.stringify(normalized));
        void syncSnapshotToDesktopDisk();
      }
    } catch {
      // The existing records remain readable even if migration cannot be persisted.
    }
  }
  return normalized;
}

/** Validates the available balance before any cash, wallet, or machine movement is posted. */
export function validateTreasuryEvent(
  input: TreasuryEventDraft,
  balances: TreasuryBalances,
): string | null {
  const amount = Number(input.amount);
  const fee = Number(input.fee);
  if (!Number.isFinite(amount) || amount <= 0) return "المبلغ يجب أن يكون أكبر من صفر.";
  if (!Number.isFinite(fee) || fee < 0) return "العمولة يجب أن تكون صفرًا أو أكثر.";

  let requiredAccount: TreasuryAccount | null = null;
  switch (input.kind) {
    case "wallet_withdraw":
    case "fund_machine":
      requiredAccount = "cash";
      break;
    case "wallet_deposit":
      requiredAccount = "wallet";
      break;
    case "machine_tx":
      requiredAccount = "machine";
      break;
    case "expense":
    case "withdraw":
      requiredAccount = input.source;
      break;
    case "deposit":
      requiredAccount = null;
      break;
  }

  if (requiredAccount) {
    const available = Math.max(0, Number(balances[requiredAccount]) || 0);
    if (amount > available + 0.001) {
      return `الرصيد المتاح في ${TREASURY_ACCOUNT_LABEL[requiredAccount]} (${round2(available)}) لا يكفي لتنفيذ العملية.`;
    }
  }
  return null;
}

type MirroredExpenseInput = Omit<ExpenseRecord, "id" | "created_at">;

function restoreStorageValue(key: string, previousValue: string | null): void {
  if (typeof window === "undefined") return;
  if (previousValue === null) localStorage.removeItem(key);
  else localStorage.setItem(key, previousValue);
}

/**
 * Commits one treasury event and its optional expense-page mirror as one durable
 * operation. The UI receives success only after the complete SQLite snapshot is saved.
 */
export async function addTreasuryEventDurable(
  input: Omit<TreasuryEvent, "id" | "created_at" | "receiptNo"> & { receiptNo?: string },
  mirroredExpense?: MirroredExpenseInput,
): Promise<TreasuryEvent> {
  if (typeof window === "undefined") {
    throw new Error("لا يمكن تسجيل حركة خزينة خارج نافذة التطبيق.");
  }

  const previousEvents = localStorage.getItem(EVENTS_KEY);
  const previousSequence = localStorage.getItem(RECEIPT_SEQUENCE_KEY);
  const previousExpenses = mirroredExpense
    ? localStorage.getItem("liv:mock-expenses")
    : null;

  try {
    const event = addTreasuryEvent(input);
    if (mirroredExpense) {
      addMockExpense({
        ...mirroredExpense,
        treasury_event_id: event.id,
      });
    }

    if (isDesktopApp() && !(await syncSnapshotToDesktopDisk())) {
      throw new Error("تعذر تأكيد حفظ حركة الخزينة على قاعدة البيانات المحلية.");
    }
    return event;
  } catch (error) {
    restoreStorageValue(EVENTS_KEY, previousEvents);
    restoreStorageValue(RECEIPT_SEQUENCE_KEY, previousSequence);
    if (mirroredExpense) restoreStorageValue("liv:mock-expenses", previousExpenses);

    if (isDesktopApp() && !(await syncSnapshotToDesktopDisk())) {
      throw new Error(
        "فشل حفظ الحركة، كما تعذر تأكيد استعادة الحالة السابقة على القرص. أوقف العمليات وراجع النسخة الاحتياطية فورًا.",
      );
    }
    throw error instanceof Error ? error : new Error("تعذر حفظ حركة الخزينة.");
  }
}

export function addTreasuryEvent(
  input: Omit<TreasuryEvent, "id" | "created_at" | "receiptNo"> & { receiptNo?: string },
): TreasuryEvent {
  const existing = getTreasuryEvents();
  const nextSequence = receiptSequence(existing) + 1;
  const entry: TreasuryEvent = {
    ...input,
    id: `tre-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    receiptNo: input.receiptNo ?? `TX-${String(nextSequence).padStart(6, "0")}`,
    amount: round2(Number(input.amount) || 0),
    fee: round2(Math.max(0, Number(input.fee) || 0)),
    created_at: new Date().toISOString(),
  };
  if (!writeJson(EVENTS_KEY, [entry, ...existing])) {
    throw new Error("تعذر حفظ حركة الخزينة. لم يتم تسجيل العملية.");
  }
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(
        RECEIPT_SEQUENCE_KEY,
        String(Math.max(nextSequence, receiptSequence([entry, ...existing]))),
      );
    } catch {
      // The receipt number is already persisted on the event itself.
    }
  }
  return entry;
}

/** Voids a treasury event while retaining its audit trail and receipt number. */
export function voidTreasuryEvent(
  id: string,
  reason = "إلغاء من سجل الحركات",
  actor = "إدارة النظام",
): boolean {
  const current = getTreasuryEvents();
  const target = current.find((event) => event.id === id);
  if (!target || target.voided_at) return false;
  const next = current.map((event) =>
    event.id === id
      ? {
          ...event,
          voided_at: new Date().toISOString(),
          voided_by: actor,
          void_reason: reason,
        }
      : event,
  );
  return writeJson(EVENTS_KEY, next);
}

/** Voids an event only after the audit record is durably saved to the desktop database. */
export async function voidTreasuryEventDurable(
  id: string,
  reason = "إلغاء من سجل الحركات",
  actor = "إدارة النظام",
): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const previousEvents = localStorage.getItem(EVENTS_KEY);
  if (!voidTreasuryEvent(id, reason, actor)) return false;

  if (!isDesktopApp() || (await syncSnapshotToDesktopDisk())) return true;

  restoreStorageValue(EVENTS_KEY, previousEvents);
  const rollbackSaved = await syncSnapshotToDesktopDisk();
  if (!rollbackSaved) {
    throw new Error("تعذر حفظ الإلغاء أو تأكيد استعادة الحركة السابقة على القرص.");
  }
  throw new Error("تعذر حفظ إلغاء الحركة على قاعدة البيانات المحلية؛ لم يتم اعتماد الإلغاء.");
}

/**
 * Reverses a POS expense/deposit mirror and its treasury event as one durable operation.
 * This prevents the expense screen from changing drawer reports while leaving a live
 * treasury balance entry behind.
 */
export async function voidTreasuryEventAndExpenseDurable(
  eventId: string,
  expenseId: string,
  reason: string,
  actor: string,
): Promise<boolean> {
  if (typeof window === "undefined") return false;

  const event = getTreasuryEvents().find((entry) => entry.id === eventId);
  const expense = getMockExpenses().find((entry) => entry.id === expenseId);
  if (
    !event ||
    event.voided_at ||
    !expense ||
    expense.treasury_event_id !== eventId
  ) {
    return false;
  }

  const previousEvents = localStorage.getItem(EVENTS_KEY);
  const previousExpenses = localStorage.getItem("liv:mock-expenses");

  try {
    if (!voidTreasuryEvent(eventId, reason, actor)) {
      throw new Error("تعذر تسجيل إلغاء حركة الخزينة.");
    }
    if (!deleteMockExpense(expenseId)) {
      throw new Error("تعذر إزالة سجل المصروف المرتبط بالحركة.");
    }

    if (isDesktopApp() && !(await syncSnapshotToDesktopDisk())) {
      throw new Error("تعذر تأكيد إلغاء المصروف وحركة الخزينة على القرص.");
    }
    return true;
  } catch (error) {
    restoreStorageValue(EVENTS_KEY, previousEvents);
    restoreStorageValue("liv:mock-expenses", previousExpenses);

    if (isDesktopApp() && !(await syncSnapshotToDesktopDisk())) {
      throw new Error(
        "فشل الإلغاء، كما تعذر تأكيد استعادة الدفاتر السابقة على القرص. أوقف العمليات وراجع النسخة الاحتياطية.",
      );
    }
    throw error instanceof Error ? error : new Error("تعذر إلغاء المصروف وحركة الخزينة.");
  }
}

/** Backward-compatible name; this now creates an auditable void instead of erasing history. */
export function deleteTreasuryEvent(id: string): boolean {
  return voidTreasuryEvent(id);
}

export interface ShiftTreasurySummary {
  cashDelta: number;
  /** Cash delta from wallet transfers, machine payments, and machine funding only (excludes expenses/deposits logged in mockExpenses). */
  opsCashDelta: number;
  walletDelta: number;
  machineDelta: number;
  walletFeeProfit: number;
  machineFeeProfit: number;
  totalFeeProfit: number;
  eventCount: number;
}

export function computeShiftTreasurySummary(shiftId: string): ShiftTreasurySummary {
  const events = getTreasuryEvents().filter((e) => e.shiftId === shiftId && !e.voided_at);
  let cashDelta = 0;
  let opsCashDelta = 0;
  let walletDelta = 0;
  let machineDelta = 0;
  let walletFeeProfit = 0;
  let machineFeeProfit = 0;

  for (const e of events) {
    const amt = Number(e.amount) || 0;
    const fee = Number(e.fee) || 0;
    switch (e.kind) {
      case "wallet_withdraw":
        // Client sends wallet (+amt + fee if sent via wallet) -> we hand out cash (-amt)
        walletDelta += amt + fee;
        cashDelta -= amt;
        opsCashDelta -= amt;
        walletFeeProfit += fee;
        break;
      case "wallet_deposit":
        // We send wallet (-amt) -> client pays cash (+amt + fee)
        walletDelta -= amt;
        cashDelta += amt + fee;
        opsCashDelta += amt + fee;
        walletFeeProfit += fee;
        break;
      case "machine_tx":
        // Machine loses base amount (-amt) -> cash drawer gains base + fee (+amt + fee)
        machineDelta -= amt;
        cashDelta += amt + fee;
        opsCashDelta += amt + fee;
        machineFeeProfit += fee;
        break;
      case "fund_machine":
        // Move cash from drawer -> machine
        cashDelta -= amt;
        opsCashDelta -= amt;
        machineDelta += amt;
        break;
      case "expense":
      case "withdraw":
        if (e.source === "cash") cashDelta -= amt;
        else if (e.source === "wallet") walletDelta -= amt;
        else if (e.source === "machine") machineDelta -= amt;
        break;
      case "deposit":
        if (e.source === "cash") cashDelta += amt;
        else if (e.source === "wallet") walletDelta += amt;
        else if (e.source === "machine") machineDelta += amt;
        break;
    }
  }

  return {
    cashDelta: round2(cashDelta),
    opsCashDelta: round2(opsCashDelta),
    walletDelta: round2(walletDelta),
    machineDelta: round2(machineDelta),
    walletFeeProfit: round2(walletFeeProfit),
    machineFeeProfit: round2(machineFeeProfit),
    totalFeeProfit: round2(walletFeeProfit + machineFeeProfit),
    eventCount: events.length,
  };
}
