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
  completeAppClose: () => Promise<void>;
  cancelAppClose: () => Promise<void>;
  markDesktopReady: () => Promise<void>;
  markDesktopLoadFailed: () => Promise<void>;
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
  setPendingExitState: (pendingCount: number | null) => Promise<void>;
  openExternal?: (appUrl: string, webUrl: string) => Promise<{ ok: boolean }>;
}

type TauriInvoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

declare global {
  interface Window {
    livDesktop?: LivDesktopApi;
    __TAURI_INTERNALS__?: {
      invoke: TauriInvoke;
    };
    __TAURI__?: {
      event?: {
        listen: (
          eventName: string,
          handler: (event: { payload: unknown }) => void,
        ) => Promise<() => void>;
      };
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

const LOCAL_ONLY_STORE_KEYS = new Set(["liv:mock-auth-user", "liv:remembered-login-v1"]);

function isPersistableStoreKey(key: string): boolean {
  return (key.startsWith("liv:") || key.startsWith("liv_")) && !LOCAL_ONLY_STORE_KEYS.has(key);
}

/** Installs the window.livDesktop bridge backed by Tauri v2 Rust commands when running inside Tauri. */
export async function initTauriDesktopBridge(): Promise<void> {
  if (typeof window === "undefined" || window.livDesktop) return;
  const invoke = getTauriInvoke();
  if (!invoke) return;

  window.livDesktop = {
    platform: "win32",
    loadStoreData: () => invoke<Record<string, string> | null>("load_store_data"),
    saveStoreData: (snapshot) => invoke<{ ok: boolean }>("save_store_data", { snapshot }),
    completeAppClose: () => invoke<void>("complete_app_close"),
    cancelAppClose: () => invoke<void>("cancel_app_close"),
    markDesktopReady: () => invoke<void>("mark_desktop_ready"),
    markDesktopLoadFailed: () => invoke<void>("mark_desktop_load_failed"),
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
    setPendingExitState: (pendingCount) =>
      invoke<void>("set_pending_exit_state", { pendingCount }),
    openExternal: (appUrl, webUrl) =>
      invoke<{ ok: boolean }>("open_external", { appUrl, webUrl }),
  };

  // Register the Tauri event listener before SQLite hydration is marked ready.
  // Rust emits this event when Windows requests a close.
  const eventApi = window.__TAURI__?.event;
  if (!eventApi?.listen) {
    throw new Error("تعذر تهيئة مستمع أحداث Tauri اللازم لحفظ البيانات قبل الإغلاق.");
  }
  await eventApi.listen("liv:prepare-close", () => {
    window.dispatchEvent(new Event("liv:close-preparing"));
    void prepareDesktopAppClose();
  });
}

async function prepareDesktopAppClose(): Promise<void> {
  const desktop = typeof window === "undefined" ? undefined : window.livDesktop;
  if (!desktop) return;

  try {
    const backup = await triggerDesktopBackup("manual");
    if (!backup.ok) {
      throw new Error("تعذر حفظ البيانات أو التحقق من النسخة الاحتياطية على القرص.");
    }
    await desktop.completeAppClose();
  } catch (error) {
    let nativeCloseReset = false;
    try {
      await desktop.cancelAppClose();
      nativeCloseReset = true;
    } catch {
      // Keep the UI locked when the native close guard could not be reset safely.
    }
    if (nativeCloseReset) {
      window.dispatchEvent(new Event("liv:close-cancelled"));
    }
    const message = error instanceof Error ? error.message : String(error);
    window.alert(`لم يتم إغلاق LIV Cashier حفاظًا على بياناتك.\\n${message}`);
  }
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
    if (isPersistableStoreKey(key)) {
      const val = localStorage.getItem(key);
      if (val !== null) snapshot[key] = val;
    }
  }
  return snapshot;
}

/** Restores a snapshot into localStorage and clears stale app keys not present in the snapshot. */
export function applyLocalStoreSnapshot(
  snapshot: Record<string, string>,
  options: { includeDeviceAccounts?: boolean; replaceDeviceAccounts?: boolean } = {},
) {
  if (typeof window === "undefined") return;
  const keysToRemove: string[] = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (!key) continue;
    if (key === "liv:local-accounts-v1" && options.replaceDeviceAccounts !== true) continue;
    if (isPersistableStoreKey(key) && !(key in snapshot)) {
      keysToRemove.push(key);
    }
  }
  for (const key of keysToRemove) {
    localStorage.removeItem(key);
  }
  for (const [key, val] of Object.entries(snapshot)) {
    if (
      key === "liv:local-accounts-v1" &&
      options.includeDeviceAccounts !== true
    ) {
      continue;
    }
    if (isPersistableStoreKey(key)) {
      localStorage.setItem(key, val);
    }
  }
  // Imported snapshots never carry authentication state. Require a fresh login.
  localStorage.removeItem("liv:mock-auth-user");
  if (typeof sessionStorage !== "undefined") sessionStorage.removeItem("liv:mock-auth-user");
}

/** Hydrates localStorage from disk storage when running in Windows Desktop mode.
 * Throws on a real disk/database read failure so the desktop bootstrap can block safely.
 */
export async function hydrateFromDesktopDisk(): Promise<boolean> {
  if (!isDesktopApp() || !window.livDesktop) return false;

  const diskData = await window.livDesktop.loadStoreData();
  if (!diskData || Object.keys(diskData).length === 0) return false;

  applyLocalStoreSnapshot(diskData, { includeDeviceAccounts: true });
  return true;
}

let syncDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let syncWaiters: Array<(ok: boolean) => void> = [];
// Serialize writes. A caller that arrives during a write waits for its own follow-up
// snapshot to reach disk instead of receiving a premature success from the first write.
let syncQueue: Promise<boolean> = Promise.resolve(true);
let localStoreTransactionDepth = 0;
let localStoreTransactionWaiters: Array<(ok: boolean) => void> = [];
let localStoreTransactionQueue: Promise<void> = Promise.resolve();

function resolveLocalStoreTransactionWaiters(ok: boolean): void {
  const waiters = localStoreTransactionWaiters;
  localStoreTransactionWaiters = [];
  waiters.forEach((resolve) => resolve(ok));
}

function runDiskSyncNow(snapshot?: Record<string, string>): Promise<boolean> {
  const task = syncQueue
    .catch(() => false)
    .then(async () => {
      if (!isDesktopApp() || !window.livDesktop) return false;
      try {
        // A backup supplies an immutable snapshot; ordinary debounced writes
        // collect the freshest state only when their turn reaches the queue.
        const snapshotToSave = snapshot ?? collectLocalStoreSnapshot();
        const result = await window.livDesktop.saveStoreData(snapshotToSave);
        return result.ok;
      } catch {
        return false;
      }
    });
  syncQueue = task;
  return task;
}

/**
 * Commits a group of synchronous localStorage mutations as one verified SQLite snapshot.
 * On failure, the entire pre-operation snapshot is restored before an error is returned.
 */
export function runLocalStoreTransaction<T>(operation: () => T): Promise<T> {
  if (localStoreTransactionDepth > 0) return Promise.resolve(operation());
  const task = localStoreTransactionQueue.then(() => performLocalStoreTransaction(operation));
  localStoreTransactionQueue = task.then(() => undefined, () => undefined);
  return task;
}

async function performLocalStoreTransaction<T>(operation: () => T): Promise<T> {
  const before = collectLocalStoreSnapshot();
  localStoreTransactionDepth = 1;

  let result: T;
  try {
    result = operation();
  } catch (error) {
    try {
      applyLocalStoreSnapshot(before, { includeDeviceAccounts: true, replaceDeviceAccounts: true });
    } catch (rollbackError) {
      localStoreTransactionDepth = 0;
      resolveLocalStoreTransactionWaiters(false);
      throw new Error("فشلت العملية وتعذر استعادة بيانات الجهاز محليًا.", { cause: rollbackError });
    }

    if (isDesktopApp() && window.livDesktop) {
      const rollbackSaved = await runDiskSyncNow(before);
      localStoreTransactionDepth = 0;
      resolveLocalStoreTransactionWaiters(false);
      if (!rollbackSaved) {
        throw new Error("فشلت العملية وتعذر تأكيد استعادة البيانات السابقة على قاعدة البيانات.");
      }
    } else {
      localStoreTransactionDepth = 0;
      resolveLocalStoreTransactionWaiters(false);
    }
    throw error;
  }

  if (!isDesktopApp() || !window.livDesktop) {
    localStoreTransactionDepth = 0;
    resolveLocalStoreTransactionWaiters(true);
    return result;
  }

  const committedSnapshot = collectLocalStoreSnapshot();
  const persisted = await runDiskSyncNow(committedSnapshot);
  if (persisted) {
    localStoreTransactionDepth = 0;
    resolveLocalStoreTransactionWaiters(true);
    return result;
  }

  try {
    applyLocalStoreSnapshot(before, { includeDeviceAccounts: true, replaceDeviceAccounts: true });
  } catch (rollbackError) {
    localStoreTransactionDepth = 0;
    resolveLocalStoreTransactionWaiters(false);
    throw new Error("فشل حفظ العملية وتعذر استعادة البيانات السابقة محليًا.", { cause: rollbackError });
  }

  const rollbackSaved = await runDiskSyncNow(before);
  localStoreTransactionDepth = 0;
  resolveLocalStoreTransactionWaiters(false);
  if (!rollbackSaved) {
    throw new Error("فشل حفظ العملية وتعذر تأكيد استعادة البيانات السابقة. أوقف استخدام النظام وراجع قاعدة البيانات.");
  }
  throw new Error("لم يتم اعتماد العملية؛ فشل حفظها على قاعدة البيانات وتمت استعادة البيانات السابقة.");
}

/** Persists the latest local snapshot; every coalesced caller resolves from the same completed write. */
export function syncSnapshotToDesktopDisk(): Promise<boolean> {
  if (localStoreTransactionDepth > 0) {
    return new Promise((resolve) => localStoreTransactionWaiters.push(resolve));
  }
  if (!isDesktopApp() || !window.livDesktop) return Promise.resolve(false);

  return new Promise((resolve) => {
    syncWaiters.push(resolve);
    if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
    syncDebounceTimer = setTimeout(() => {
      syncDebounceTimer = null;
      const waiters = syncWaiters;
      syncWaiters = [];
      void runDiskSyncNow().then(
        (ok) => waiters.forEach((finish) => finish(ok)),
        () => waiters.forEach((finish) => finish(false)),
      );
    }, 300);
  });
}

/** Triggers a timestamped backup file inside the "النسخة الاحتياطية" folder on Windows disk. */
export async function triggerDesktopBackup(
  reason: BackupReason,
): Promise<{ ok: boolean; filePath?: string; backupDir?: string }> {
  const desktop = typeof window === "undefined" ? undefined : window.livDesktop;
  if (!isDesktopApp() || !desktop) return { ok: false };

  try {
    // Persist the exact snapshot through the same serialized queue used by
    // routine writes. This prevents a queued older snapshot from overwriting
    // the database after the backup's newer snapshot has been committed.
    const snapshot = collectLocalStoreSnapshot();
    const stored = await runDiskSyncNow(snapshot);
    if (!stored) return { ok: false };
    return await desktop.saveBackup(snapshot, reason);
  } catch {
    return { ok: false };
  }
}

/** Returns the native close-guard state before an authenticated POS shell is mounted. */
export function initialDesktopPendingExitState(hasLocalSession: boolean): number | null {
  return hasLocalSession ? null : 0;
}

/** Notifies the Rust window close guard about pending held invoices. */
export function notifyDesktopPendingExit(
  pendingCount: number | null,
): Promise<void> {
  if (isDesktopApp() && window.livDesktop) {
    return window.livDesktop.setPendingExitState(pendingCount);
  }
  return Promise.resolve();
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
