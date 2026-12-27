import { round2 } from "@/lib/pos";
import { syncSnapshotToDesktopDisk } from "@/lib/desktop-bridge";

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
  return Array.isArray(saved) && saved.length > 0 ? saved : DEFAULT_WALLET_TIERS;
}

export function saveWalletTiers(tiers: CommissionTier[]): void {
  writeJson(WALLET_TIERS_KEY, tiers);
}

export function getMachineTiers(): CommissionTier[] {
  const saved = readJson<CommissionTier[]>(MACHINE_TIERS_KEY, []);
  return Array.isArray(saved) && saved.length > 0 ? saved : DEFAULT_MACHINE_TIERS;
}

export function saveMachineTiers(tiers: CommissionTier[]): void {
  writeJson(MACHINE_TIERS_KEY, tiers);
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
    const match = /^TX-(\\d+)$/.exec(event.receiptNo ?? "");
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
  let requiredAmount = amount;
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
