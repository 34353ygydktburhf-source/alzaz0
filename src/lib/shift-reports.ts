import { syncSnapshotToDesktopDisk } from "@/lib/desktop-bridge";
import { round2 } from "@/lib/pos";

export interface ShiftReport {
  id: string;
  reportNo: number;
  shiftId: string;
  cashierName: string;
  openedAt: string;
  closedAt: string;
  notes: string;
  openingCash: number;
  openingWallet: number;
  openingMachine: number;
  salesCount: number;
  salesTotal: number;
  cashSales: number;
  walletSales: number;
  cardSales: number;
  creditSales: number;
  normalReturnsCount: number;
  normalReturnsTotal: number;
  damagedReturnsCount: number;
  damagedReturnsTotal: number;
  expensesTotal: number;
  supplierPaymentsTotal: number;
  customerCollectionsTotal: number;
  depositsTotal: number;
  damagedGoodsLoss: number;
  opsCashDelta: number;
  walletDelta: number;
  machineDelta: number;
  opsFeeProfit: number;
  closingWallet: number;
  closingMachine: number;
  expectedCash: number;
  countedCash: number;
  difference: number;
}

const STORAGE_KEY = "liv:shift-reports-v1";
export const SHIFT_REPORTS_EVENT = "liv:shift-reports-updated";

export function getShiftReports(): ShiftReport[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as ShiftReport[]) : [];
  } catch {
    return [];
  }
}

function saveShiftReports(list: ShiftReport[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    void syncSnapshotToDesktopDisk();
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(new CustomEvent(SHIFT_REPORTS_EVENT));
}

export function addShiftReport(
  input: Omit<ShiftReport, "id" | "reportNo">,
): ShiftReport {
  const current = getShiftReports();
  const maxNo = current.reduce((m, r) => Math.max(m, Number(r.reportNo) || 0), 0);
  const entry: ShiftReport = {
    ...input,
    id: `sr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    reportNo: maxNo + 1,
    openingCash: round2(input.openingCash),
    openingWallet: round2(input.openingWallet),
    openingMachine: round2(input.openingMachine),
    salesTotal: round2(input.salesTotal),
    cashSales: round2(input.cashSales),
    walletSales: round2(input.walletSales),
    cardSales: round2(input.cardSales),
    creditSales: round2(input.creditSales),
    normalReturnsTotal: round2(input.normalReturnsTotal),
    damagedReturnsTotal: round2(input.damagedReturnsTotal),
    expensesTotal: round2(input.expensesTotal),
    supplierPaymentsTotal: round2(input.supplierPaymentsTotal),
    customerCollectionsTotal: round2(input.customerCollectionsTotal),
    depositsTotal: round2(input.depositsTotal),
    damagedGoodsLoss: round2(input.damagedGoodsLoss),
    opsCashDelta: round2(input.opsCashDelta),
    walletDelta: round2(input.walletDelta),
    machineDelta: round2(input.machineDelta),
    opsFeeProfit: round2(input.opsFeeProfit),
    closingWallet: round2(input.closingWallet),
    closingMachine: round2(input.closingMachine),
    expectedCash: round2(input.expectedCash),
    countedCash: round2(input.countedCash),
    difference: round2(input.difference),
  };
  saveShiftReports([entry, ...current]);
  return entry;
}

export function deleteShiftReport(id: string): boolean {
  const current = getShiftReports();
  const next = current.filter((r) => r.id !== id);
  if (next.length === current.length) return false;
  saveShiftReports(next);
  return true;
}
