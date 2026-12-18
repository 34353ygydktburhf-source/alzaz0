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
  created_at: string;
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

/** Validate ordered integer EGP ranges so each whole-pound amount resolves unambiguously. */
export function validateCommissionTiers(tiers: CommissionTier[]): string | null {
  if (!Array.isArray(tiers) || tiers.length === 0) {
    return "يجب إضافة شريحة عمولة واحدة على الأقل.";
  }

  const sorted = [...tiers].sort((a, b) => a.minAmount - b.minAmount);
  const ids = new Set<string>();
  for (const tier of sorted) {
    if (!tier.id || ids.has(tier.id)) return "معرّفات شرائح العمولة يجب أن تكون فريدة.";
    ids.add(tier.id);
    if (
      !Number.isFinite(tier.minAmount) ||
      !Number.isFinite(tier.maxAmount) ||
      !Number.isFinite(tier.fee) ||
      !Number.isInteger(tier.minAmount) ||
      !Number.isInteger(tier.maxAmount) ||
      tier.minAmount < 0 ||
      tier.maxAmount < tier.minAmount ||
      tier.fee < 0
    ) {
      return "تأكد أن حدود الشريحة أرقام صحيحة، وأن الحد الأعلى لا يقل عن الأدنى والعمولة غير سالبة.";
    }
  }

  for (let index = 1; index < sorted.length; index += 1) {
    const previous = sorted[index - 1]!;
    const current = sorted[index]!;
    if (current.minAmount <= previous.maxAmount) {
      return "هناك تداخل بين شرائح العمولة. اجعل بداية كل شريحة بعد نهاية السابقة.";
    }
    if (current.minAmount > previous.maxAmount + 1) {
      return "هناك مبالغ بلا شريحة عمولة بين نطاقين. أكمل النطاقات المتتابعة.";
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

export function getTreasuryEvents(): TreasuryEvent[] {
  const saved = readJson<TreasuryEvent[]>(EVENTS_KEY, []);
  return Array.isArray(saved) ? saved : [];
}

export function addTreasuryEvent(
  input: Omit<TreasuryEvent, "id" | "created_at">,
): TreasuryEvent {
  const entry: TreasuryEvent = {
    ...input,
    id: `tre-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    amount: round2(Number(input.amount) || 0),
    fee: round2(Math.max(0, Number(input.fee) || 0)),
    created_at: new Date().toISOString(),
  };
  const next = [entry, ...getTreasuryEvents()];
  writeJson(EVENTS_KEY, next);
  return entry;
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
