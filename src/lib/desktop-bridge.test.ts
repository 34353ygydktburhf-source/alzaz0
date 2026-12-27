import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applyLocalStoreSnapshot,
  collectLocalStoreSnapshot,
  hydrateFromDesktopDisk,
  runLocalStoreTransaction,
  syncSnapshotToDesktopDisk,
  initialDesktopPendingExitState,
  notifyDesktopPendingExit,
  triggerDesktopBackup,
  type LivDesktopApi,
} from "./desktop-bridge";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("desktop disk snapshot persistence", () => {
  let writes: Record<string, string>[];
  let backups: Record<string, string>[];
  let releaseFirstWrite: ReturnType<typeof deferred<{ ok: boolean }>>;

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    writes = [];
    backups = [];
    releaseFirstWrite = deferred<{ ok: boolean }>();

    const desktopApi: Partial<LivDesktopApi> = {
      platform: "win32",
      loadStoreData: async () => ({}),
      saveStoreData: async (snapshot) => {
        writes.push({ ...snapshot });
        if (writes.length === 1) return releaseFirstWrite.promise;
        return { ok: true };
      },
      saveBackup: async (snapshot) => {
        backups.push({ ...snapshot });
        return { ok: true };
      },
      getBackupDir: async () => "C:\\LIV\\Backups",
      chooseBackupDir: async () => null,
      listBackups: async () => [],
      restoreBackup: async () => null,
      setPendingExitState: () => undefined,
    };
    window.livDesktop = desktopApi as LivDesktopApi;
  });

  afterEach(() => {
    delete window.livDesktop;
    vi.useRealTimers();
  });

  it("waits for the latest snapshot write when an earlier disk write is still running", async () => {
    localStorage.setItem("liv:test-value", "first");

    const firstSave = syncSnapshotToDesktopDisk();
    await vi.advanceTimersByTimeAsync(300);
    await Promise.resolve();

    expect(writes).toHaveLength(1);
    expect(writes[0]?.["liv:test-value"]).toBe("first");

    localStorage.setItem("liv:test-value", "latest");
    const latestSave = syncSnapshotToDesktopDisk();
    await vi.advanceTimersByTimeAsync(300);
    await Promise.resolve();

    // The second save is queued behind the in-flight write, not reported as complete.
    expect(writes).toHaveLength(1);

    releaseFirstWrite.resolve({ ok: true });
    await expect(firstSave).resolves.toBe(true);
    await expect(latestSave).resolves.toBe(true);

    expect(writes).toHaveLength(2);
    expect(writes[1]?.["liv:test-value"]).toBe("latest");
  });

  it("queues backup snapshots behind older writes and persists the backup snapshot last", async () => {
    localStorage.setItem("liv:test-value", "older");
    const olderSave = syncSnapshotToDesktopDisk();
    await vi.advanceTimersByTimeAsync(300);
    await Promise.resolve();

    expect(writes).toHaveLength(1);
    expect(writes[0]?.["liv:test-value"]).toBe("older");

    localStorage.setItem("liv:test-value", "backup-latest");
    const backup = triggerDesktopBackup("manual");
    await Promise.resolve();

    // The backup must wait for the in-flight write before writing its own snapshot.
    expect(writes).toHaveLength(1);
    expect(backups).toHaveLength(0);

    releaseFirstWrite.resolve({ ok: true });
    await expect(olderSave).resolves.toBe(true);
    await expect(backup).resolves.toMatchObject({ ok: true });

    expect(writes).toHaveLength(2);
    expect(writes[1]?.["liv:test-value"]).toBe("backup-latest");
    expect(backups).toHaveLength(1);
    expect(backups[0]?.["liv:test-value"]).toBe("backup-latest");
  });

  it("propagates desktop database read failures so startup can remain blocked", async () => {
    window.livDesktop = {
      ...window.livDesktop!,
      loadStoreData: async () => {
        throw new Error("SQLite read failed");
      },
    };

    await expect(hydrateFromDesktopDisk()).rejects.toThrow("SQLite read failed");
  });

  it("resolves every caller when several changes share one debounce window", async () => {
    localStorage.setItem("liv:test-value", "first");
    const firstSave = syncSnapshotToDesktopDisk();

    await vi.advanceTimersByTimeAsync(150);
    localStorage.setItem("liv:test-value", "coalesced-latest");
    const secondSave = syncSnapshotToDesktopDisk();

    await vi.advanceTimersByTimeAsync(300);
    await Promise.resolve();

    expect(writes).toHaveLength(1);
    expect(writes[0]?.["liv:test-value"]).toBe("coalesced-latest");

    releaseFirstWrite.resolve({ ok: true });
    await expect(firstSave).resolves.toBe(true);
    await expect(secondSave).resolves.toBe(true);
    expect(writes).toHaveLength(1);
  });
  it("keeps account records in the local SQLite snapshot but excludes active sessions", () => {
    localStorage.setItem("liv:local-accounts-v1", '[{"id":"owner"}]');
    localStorage.setItem("liv:mock-auth-user", '{"id":"owner","role":"admin"}');
    localStorage.setItem("liv:business-data", "value");

    expect(collectLocalStoreSnapshot()).toEqual({
      "liv:local-accounts-v1": '[{"id":"owner"}]',
      "liv:business-data": "value",
    });

    applyLocalStoreSnapshot({
      "liv:restored-data": "restored",
      "liv:local-accounts-v1": '[{"id":"attacker"}]',
    });
    expect(localStorage.getItem("liv:local-accounts-v1")).toBe('[{"id":"owner"}]');
    expect(localStorage.getItem("liv:restored-data")).toBe("restored");
    expect(localStorage.getItem("liv:business-data")).toBeNull();
    expect(localStorage.getItem("liv:mock-auth-user")).toBeNull();
    expect(sessionStorage.getItem("liv:mock-auth-user")).toBeNull();
  });

  it("commits grouped local changes as one SQLite snapshot", async () => {
    localStorage.setItem("liv:atomic-value", "before");
    const saved: Record<string, string>[] = [];
    window.livDesktop = {
      ...window.livDesktop!,
      saveStoreData: async (snapshot) => {
        saved.push({ ...snapshot });
        return { ok: true };
      },
    };

    await expect(runLocalStoreTransaction(() => {
      localStorage.setItem("liv:atomic-value", "after");
      localStorage.setItem("liv:atomic-extra", "added");
      void syncSnapshotToDesktopDisk();
      return 42;
    })).resolves.toBe(42);

    expect(saved).toHaveLength(1);
    expect(saved[0]?.["liv:atomic-value"]).toBe("after");
    expect(saved[0]?.["liv:atomic-extra"]).toBe("added");
  });

  it("rolls back the complete local snapshot when a grouped write fails", async () => {
    localStorage.setItem("liv:atomic-value", "before");
    localStorage.setItem("liv:local-accounts-v1", '[{"id":"before-owner"}]');
    const saved: Record<string, string>[] = [];
    let attempt = 0;
    window.livDesktop = {
      ...window.livDesktop!,
      saveStoreData: async (snapshot) => {
        saved.push({ ...snapshot });
        attempt += 1;
        return { ok: attempt > 1 };
      },
    };

    await expect(runLocalStoreTransaction(() => {
      localStorage.setItem("liv:atomic-value", "after");
      localStorage.setItem("liv:atomic-extra", "added");
      localStorage.setItem("liv:local-accounts-v1", '[{"id":"after-owner"}]');
      return true;
    })).rejects.toThrow("لم يتم اعتماد العملية");

    expect(localStorage.getItem("liv:atomic-value")).toBe("before");
    expect(localStorage.getItem("liv:atomic-extra")).toBeNull();
    expect(localStorage.getItem("liv:local-accounts-v1")).toBe('[{"id":"before-owner"}]');
    expect(saved).toHaveLength(2);
    expect(saved[0]?.["liv:atomic-value"]).toBe("after");
    expect(saved[1]?.["liv:atomic-value"]).toBe("before");
  });

  it("keeps ordinary snapshot syncs behind an in-flight local transaction commit", async () => {
    const commit = deferred<{ ok: boolean }>();
    const started = deferred<void>();
    const saved: Record<string, string>[] = [];

    localStorage.setItem("liv:transaction-race", "before");
    window.livDesktop = {
      ...window.livDesktop!,
      saveStoreData: async (snapshot) => {
        saved.push({ ...snapshot });
        started.resolve();
        return commit.promise;
      },
    };

    const transaction = runLocalStoreTransaction(() => {
      localStorage.setItem("liv:transaction-race", "after");
      return true;
    });

    await started.promise;
    const ordinarySync = syncSnapshotToDesktopDisk();
    let ordinarySyncSettled = false;
    void ordinarySync.then(() => {
      ordinarySyncSettled = true;
    });

    expect(ordinarySyncSettled).toBe(false);
    expect(saved).toHaveLength(1);

    commit.resolve({ ok: true });
    await expect(transaction).resolves.toBe(true);
    await expect(ordinarySync).resolves.toBe(true);
    expect(saved).toHaveLength(1);
  });

  it("starts with a clear close guard without a local session and unknown with a session", () => {
    expect(initialDesktopPendingExitState(false)).toBe(0);
    expect(initialDesktopPendingExitState(true)).toBeNull();
  });

  it("marks the native close guard clear when the app is on the unauthenticated screen", async () => {
    const setPendingExitState = vi.fn().mockResolvedValue(undefined);
    window.livDesktop = {
      ...window.livDesktop!,
      setPendingExitState,
    };

    await notifyDesktopPendingExit(0);

    expect(setPendingExitState).toHaveBeenCalledWith(0);
  });

});
