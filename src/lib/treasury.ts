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
  shiftId: string;
  kind: TreasuryEventKind;
  source: TreasuryAccount;
  amount: number;
  fee: number;
  serviceType?: string;
  note: string;
  cashierName?: string;
  receiptNo?: string;
  created_at: string;
}

export interface TreasuryBalances {
  cash: number;
  wallet: number;
  machine: number;
}

function isServiceReceiptKind(kind: TreasuryEventKind): boolean {
  return kind === "machine_tx" || kind === "wallet_withdraw" || kind === "wallet_deposit";
}

function formatReceiptNo(seq: number): string {
  return `TX-${String(seq).padStart(6, "0")}`;
}

function nextReceiptSeq(events: TreasuryEvent[]): number {
  let maxSeq = 0;
  for (const ev of events) {
    if (!ev.receiptNo) continue;
    const m = /^TX-(\d+)$/.exec(ev.receiptNo);
    if (m) maxSeq = Math.max(maxSeq, Number(m[1]) || 0);
  }
  return maxSeq + 1;
}

export function validateTreasuryEvent(
  input: Pick<TreasuryEvent, "kind" | "source" | "amount" | "fee">,
  balances: TreasuryBalances,
): string | null {
  const amt = Number(input.amount);
  const fee = Number(input.fee ?? 0);
  if (!Number.isFinite(amt) || amt <= 0) {
    return "أدخل مبلغاً صحيحاً أكبر من صفر.";
  }
  if (!Number.isFinite(fee) || fee < 0) {
    return "أدخل قيمة عمولة صحيحة (0 أو أكبر).";
  }
  switch (input.kind) {
    case "wallet_withdraw":
      if (amt > balances.cash) {
        return `رصيد الدرج النقدي غير كافٍ لسحب ${round2(amt)} ج.م.`;
      }
      return null;
    case "wallet_deposit":
      if (amt > balances.wallet) {
        return `رصيد المحفظة الإلكترونية غير كافٍ لتحويل ${round2(amt)} ج.م.`;
      }
      return null;
    case "machine_tx":
      if (amt > balances.machine) {
        return `رصيد المكنة غير كافٍ لتنفيذ معاملة بقيمة ${round2(amt)} ج.م.`;
      }
      return null;
    case "fund_machine":
      if (amt > balances.cash) {
        return `رصيد الدرج النقدي غير كافٍ لتغذية المكنة بمبلغ ${round2(amt)} ج.م.`;
      }
      return null;
    case "deposit":
      return null;
    case "expense":
    case "withdraw":
      if (input.source === "cash" && amt > balances.cash) {
        return `رصيد الدرج النقدي غير كافٍ.`;
      }
      if (input.source === "wallet" && amt > balances.wallet) {
        return `رصيد المحفظة الإلكترونية غير كافٍ.`;
      }
      if (input.source === "machine" && amt > balances.machine) {
        return `رصيد المكنة غير كافٍ.`;
      }
      return null;
    default:
      return null;
  }
}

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

function writeJson(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
    void syncSnapshotToDesktopDisk();
  } catch {
    // ignore storage errors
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

export function getTreasuryEvents(): TreasuryEvent[] {
  const saved = readJson<TreasuryEvent[]>(EVENTS_KEY, []);
  if (!Array.isArray(saved)) return [];
  let changed = false;
  // Migrate oldest-first so legacy service events get deterministic receipt numbers
  const copy = [...saved];
  let seq = nextReceiptSeq(copy);
  for (let i = copy.length - 1; i >= 0; i -= 1) {
    const ev = copy[i];
    if (!ev) continue;
    if (isServiceReceiptKind(ev.kind) && !ev.receiptNo) {
      copy[i] = { ...ev, receiptNo: formatReceiptNo(seq) };
      seq += 1;
      changed = true;
    }
  }
  if (changed) {
    writeJson(EVENTS_KEY, copy);
  }
  return copy;
}

export function addTreasuryEvent(
  input: Omit<TreasuryEvent, "id" | "created_at">,
): TreasuryEvent {
  const existing = getTreasuryEvents();
  const receiptNo =
    input.receiptNo ??
    (isServiceReceiptKind(input.kind) ? formatReceiptNo(nextReceiptSeq(existing)) : undefined);
  const entry: TreasuryEvent = {
    ...input,
    id: `tre-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    amount: round2(Number(input.amount) || 0),
    fee: round2(Math.max(0, Number(input.fee) || 0)),
    ...(receiptNo ? { receiptNo } : {}),
    created_at: new Date().toISOString(),
  };
  const next = [entry, ...existing];
  writeJson(EVENTS_KEY, next);
  return entry;
}

export function deleteTreasuryEvent(id: string): boolean {
  const current = getTreasuryEvents();
  const next = current.filter((e) => e.id !== id);
  if (next.length === current.length) return false;
  writeJson(EVENTS_KEY, next);
  return true;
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
  const events = getTreasuryEvents().filter((e) => e.shiftId === shiftId);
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
