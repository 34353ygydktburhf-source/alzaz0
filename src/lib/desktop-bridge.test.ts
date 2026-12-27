import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  hydrateFromDesktopDisk,
  syncSnapshotToDesktopDisk,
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
});
