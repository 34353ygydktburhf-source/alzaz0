export type BackupReason = "shift_close" | "periodic" | "manual";

export interface DesktopBackupInfo {
  fileName: string;
  filePath: string;
  reason: BackupReason;
  createdAt: string;
  sizeBytes: number;
}

export interface LivDesktopApi {
  platform: string;
  loadStoreData: () => Promise<Record<string, string> | null>;
  saveStoreData: (snapshot: Record<string, string>) => Promise<{ ok: boolean }>;
  saveStoreDataSync?: (snapshot: Record<string, string>) => { ok: boolean };
  saveBackup: (
    snapshot: Record<string, string>,
    reason: BackupReason,
  ) => Promise<{ ok: boolean; filePath?: string; backupDir?: string }>;
  getBackupDir: () => Promise<string>;
  openBackupDir?: () => Promise<{ ok: boolean }>;
  chooseBackupDir: () => Promise<string | null>;
  listBackups: () => Promise<DesktopBackupInfo[]>;
  restoreBackup: (filePath: string) => Promise<Record<string, string> | null>;
  deleteBackup?: (filePath: string) => Promise<boolean>;
  saveExportFile?: (
    fileName: string,
    content: string,
  ) => Promise<{ ok: boolean; filePath?: string; backupDir?: string }>;
  setPendingExitState: (pendingCount: number) => void;
  confirmClose: () => Promise<void>;
  openExternal?: (appUrl: string, webUrl: string) => Promise<{ ok: boolean }>;
}

type TauriInvoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

declare global {
  interface Window {
    livDesktop?: LivDesktopApi;
    __TAURI_INTERNALS__?: {
      invoke: TauriInvoke;
    };
  }
}

function getTauriInvoke(): TauriInvoke | null {
  if (typeof window === "undefined") return null;
  if (window.__TAURI_INTERNALS__ && typeof window.__TAURI_INTERNALS__.invoke === "function") {
    return window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
  }
  return null;
}

/** Installs the window.livDesktop bridge backed by Tauri v2 Rust commands when running inside Tauri. */
export function initTauriDesktopBridge(): void {
  if (typeof window === "undefined" || window.livDesktop) return;
  const invoke = getTauriInvoke();
  if (!invoke) return;

  window.livDesktop = {
    platform: "win32",
    loadStoreData: () => invoke<Record<string, string> | null>("load_store_data"),
    saveStoreData: (snapshot) => invoke<{ ok: boolean }>("save_store_data", { snapshot }),
    // Intentional non-blocking write to avoid freezing the Windows UI thread during unload.
    saveStoreDataSync: (snapshot) => {
      void invoke<{ ok: boolean }>("save_store_data", { snapshot });
      return { ok: true };
    },
    saveBackup: (snapshot, reason) =>
      invoke<{ ok: boolean; filePath?: string; backupDir?: string }>("save_backup", {
        snapshot,
        reason,
      }),
    getBackupDir: () => invoke<string>("get_backup_dir"),
    openBackupDir: () => invoke<{ ok: boolean }>("open_backup_dir"),
    chooseBackupDir: () => invoke<string | null>("choose_backup_dir"),
    listBackups: () => invoke<DesktopBackupInfo[]>("list_backups"),
    restoreBackup: (filePath) => invoke<Record<string, string> | null>("restore_backup", { filePath }),
    deleteBackup: (filePath) => invoke<boolean>("delete_backup", { filePath }),
    saveExportFile: (fileName, content) =>
      invoke<{ ok: boolean; filePath?: string; backupDir?: string }>("save_export_file", {
        fileName,
        content,
      }),
    setPendingExitState: (pendingCount) => {
      void invoke<void>("set_pending_exit_state", { pendingCount });
    },
    confirmClose: () => invoke<void>("confirm_desktop_close"),
    openExternal: (appUrl, webUrl) =>
      invoke<{ ok: boolean }>("open_external", { appUrl, webUrl }),
  };

  window.addEventListener("liv:desktop-close-requested", () => {
    void handleDesktopCloseRequest();
  });
}

export function isDesktopApp(): boolean {
  if (typeof window === "undefined") return false;
  if (!window.livDesktop && getTauriInvoke()) {
    initTauriDesktopBridge();
  }
  return Boolean(window.livDesktop);
}

/** Resolves public asset path safely for both Web routes and Tauri desktop protocol. */
export function assetUrl(fileName: string): string {
  const clean = fileName.replace(/^\/+/, "");
  return isDesktopApp() ? `./${clean}` : `/${clean}`;
}

/** Collects all LIV Cashier local keys into a single serializable snapshot. */
export function collectLocalStoreSnapshot(): Record<string, string> {
  if (typeof window === "undefined") return {};
  const snapshot: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (!key) continue;
    if (
      key.startsWith("liv:") ||
      key.startsWith("liv_") ||
      key.startsWith("liv-pos-cart:")
    ) {
      const val = localStorage.getItem(key);
      if (val !== null) snapshot[key] = val;
    }
  }
  return snapshot;
}

/** Restores a snapshot into localStorage and clears stale app keys not present in the snapshot. */
export function applyLocalStoreSnapshot(snapshot: Record<string, string>) {
  if (typeof window === "undefined") return;
  const keysToRemove: string[] = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (!key) continue;
    if (
      (key.startsWith("liv:") ||
        key.startsWith("liv_") ||
        key.startsWith("liv-pos-cart:")) &&
      !(key in snapshot)
    ) {
      keysToRemove.push(key);
    }
  }
  for (const key of keysToRemove) {
    localStorage.removeItem(key);
  }
  for (const [key, val] of Object.entries(snapshot)) {
    if (
      key.startsWith("liv:") ||
      key.startsWith("liv_") ||
      key.startsWith("liv-pos-cart:")
    ) {
      localStorage.setItem(key, val);
    }
  }
}

/** Hydrates localStorage from disk storage when running in Windows Desktop mode. */
export async function hydrateFromDesktopDisk(): Promise<boolean> {
  if (!isDesktopApp() || !window.livDesktop) return false;
  const diskData = await window.livDesktop.loadStoreData();
  if (!diskData || Object.keys(diskData).length === 0) return false;
  applyLocalStoreSnapshot(diskData);
  return true;
}

type SyncWaiter = (success: boolean) => void;

let syncDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let syncInFlight: Promise<boolean> | null = null;
let pendingSyncWaiters: SyncWaiter[] = [];
let closeSaveInProgress = false;

async function runDiskSyncNow(force = false): Promise<boolean> {
  if (!isDesktopApp() || !window.livDesktop) return false;

  if (syncInFlight) {
    const activeSave = syncInFlight;
    const activeResult = await activeSave;
    if (syncInFlight === activeSave) syncInFlight = null;

    if (force || pendingSyncWaiters.length > 0) {
      const nextResult = await runDiskSyncNow(force && pendingSyncWaiters.length === 0);
      return activeResult && nextResult;
    }
    return activeResult;
  }

  if (!force && pendingSyncWaiters.length === 0) return true;

  const waiters = pendingSyncWaiters.splice(0);
  const snapshot = collectLocalStoreSnapshot();
  const activeSave = (async () => {
    try {
      const result = await window.livDesktop!.saveStoreData(snapshot);
      return result.ok;
    } catch {
      return false;
    }
  })();
  syncInFlight = activeSave;

  const success = await activeSave;
  if (syncInFlight === activeSave) syncInFlight = null;
  waiters.forEach((resolve) => resolve(success));

  if (pendingSyncWaiters.length > 0) {
    const nextResult = await runDiskSyncNow();
    return success && nextResult;
  }
  return success;
}

/** Persists local data to disk after a short debounce; all callers receive the result of their write. */
export function syncSnapshotToDesktopDisk(): Promise<boolean> {
  if (!isDesktopApp() || !window.livDesktop) return Promise.resolve(false);

  const result = new Promise<boolean>((resolve) => {
    pendingSyncWaiters.push(resolve);
  });

  if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
  syncDebounceTimer = setTimeout(() => {
    syncDebounceTimer = null;
    void runDiskSyncNow();
  }, 300);

  return result;
}

/** Forces the latest localStorage snapshot to SQLite and waits for every queued write. */
export async function flushSnapshotToDesktopDisk(): Promise<boolean> {
  if (!isDesktopApp() || !window.livDesktop) return false;
  if (syncDebounceTimer) {
    clearTimeout(syncDebounceTimer);
    syncDebounceTimer = null;
  }
  return runDiskSyncNow(true);
}

/** Keeps all queued local writes from being left behind when the user closes Windows Desktop. */
async function handleDesktopCloseRequest(): Promise<void> {
  if (closeSaveInProgress || !window.livDesktop) return;
  closeSaveInProgress = true;

  try {
    const flushed = await flushSnapshotToDesktopDisk();
    if (!flushed) throw new Error("تعذّر حفظ قاعدة البيانات المحلية.");

    const backup = await triggerDesktopBackup("manual");
    if (!backup.ok) throw new Error("تعذّر إنشاء النسخة الاحتياطية الأخيرة.");

    await window.livDesktop.confirmClose();
  } catch (error) {
    closeSaveInProgress = false;
    const message =
      error instanceof Error ? error.message : "حدث خطأ غير معروف أثناء حفظ بيانات المحل.";
    window.alert(
      `لم يتم إغلاق LIV Cashier لأن حفظ البيانات لم يكتمل. ${message} حاول مرة أخرى بعد التأكد من صلاحية مجلد البيانات.`,
    );
  }
}

/** Best-effort immediate flush used by beforeunload; native close waits for the awaited flush path. */
export function syncSnapshotToDesktopDiskSync(): boolean {
  if (!isDesktopApp() || !window.livDesktop) return false;
  void flushSnapshotToDesktopDisk();
  return true;
}

/** Triggers a timestamped backup file inside the "النسخة الاحتياطية" folder on Windows disk. */
export async function triggerDesktopBackup(
  reason: BackupReason,
): Promise<{ ok: boolean; filePath?: string; backupDir?: string }> {
  const snapshot = collectLocalStoreSnapshot();
  if (isDesktopApp() && window.livDesktop) {
    try {
      const saved = await window.livDesktop.saveStoreData(snapshot);
      if (!saved.ok) return { ok: false };
      return await window.livDesktop.saveBackup(snapshot, reason);
    } catch {
      return { ok: false };
    }
  }
  return { ok: false };
}

/** Notifies the Rust window close guard about pending held invoices. */
export function notifyDesktopPendingExit(pendingCount: number) {
  if (isDesktopApp() && window.livDesktop) {
    window.livDesktop.setPendingExitState(pendingCount);
  }
}

/** Saves an exported file (CSV or JSON). On Windows Desktop it writes to the backup folder and opens it. */
function normalizeCsvForExcel(fileName: string, content: string): string {
  if (!fileName.toLowerCase().endsWith(".csv")) return content;
  const clean = content.replace(/^\uFEFF/, "");
  if (clean.startsWith("sep=")) return "\uFEFF" + clean;
  return "\uFEFFsep=,\r\n" + clean.replace(/\r?\n/g, "\r\n");
}

export async function saveExportedFile(
  fileName: string,
  rawContent: string,
  mimeType: string,
  openFolder = false,
): Promise<{ mode: "desktop" | "browser"; filePath?: string; backupDir?: string }> {
  const content = normalizeCsvForExcel(fileName, rawContent);
  if (isDesktopApp() && window.livDesktop?.saveExportFile) {
    try {
      const res = await window.livDesktop.saveExportFile(fileName, content);
      if (res.ok) {
        if (openFolder) {
          void window.livDesktop.openBackupDir?.();
        }
        return { mode: "desktop", filePath: res.filePath, backupDir: res.backupDir };
      }
    } catch {
      // Fall back to browser download below.
    }
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
  return { mode: "browser" };
}
