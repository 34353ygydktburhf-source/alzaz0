import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applyLocalStoreSnapshot,
  flushSnapshotToDesktopDisk,
  hydrateFromDesktopDisk,
  initTauriDesktopBridge,
  syncSnapshotToDesktopDisk,
  triggerDesktopBackup,
} from "./desktop-bridge";

describe("Windows desktop local persistence bridge", () => {
  beforeEach(() => {
    localStorage.clear();
    delete window.livDesktop;
    delete window.__TAURI_INTERNALS__;
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    delete window.livDesktop;
    delete window.__TAURI_INTERNALS__;
  });

  it("restores the exact app snapshot and removes stale cart keys", () => {
    localStorage.setItem("liv:old-setting", "old");
    localStorage.setItem("liv-pos-cart:stale-session", "stale");
    localStorage.setItem("unrelated-site-key", "keep");

    applyLocalStoreSnapshot({
      "liv:store-name": "المتجر",
      "liv-pos-cart:active-session": JSON.stringify({ items: [] }),
    });

    expect(localStorage.getItem("liv:old-setting")).toBeNull();
    expect(localStorage.getItem("liv-pos-cart:stale-session")).toBeNull();
    expect(localStorage.getItem("liv:store-name")).toBe("المتجر");
    expect(localStorage.getItem("liv-pos-cart:active-session")).toBe(JSON.stringify({ items: [] }));
    expect(localStorage.getItem("unrelated-site-key")).toBe("keep");
  });

  it("resolves all coalesced writes after the latest snapshot is saved", async () => {
    vi.useFakeTimers();
    const savedSnapshots: Record<string, string>[] = [];
    const invoke = vi.fn(async (command: string, args?: Record<string, unknown>) => {
      if (command === "save_store_data") {
        savedSnapshots.push(args?.snapshot as Record<string, string>);
        return { ok: true };
      }
      return undefined;
    });

    window.__TAURI_INTERNALS__ = {
      invoke: invoke as unknown as NonNullable<Window["__TAURI_INTERNALS"]>["invoke"],
    };
    initTauriDesktopBridge();

    localStorage.setItem("liv:setting", "first");
    const firstWrite = syncSnapshotToDesktopDisk();
    localStorage.setItem("liv:setting", "latest");
    const secondWrite = syncSnapshotToDesktopDisk();

    await vi.advanceTimersByTimeAsync(300);

    await expect(Promise.all([firstWrite, secondWrite])).resolves.toEqual([true, true]);
    expect(savedSnapshots).toHaveLength(1);
    expect(savedSnapshots[0]).toMatchObject({ "liv:setting": "latest" });
  });

  it("does not silently continue when the local database cannot be read", async () => {
    const invoke = vi.fn(async (command: string) => {
      if (command === "load_store_data") {
        throw new Error("SQLite read failed");
      }
      return undefined;
    });

    window.__TAURI_INTERNALS__ = {
      invoke: invoke as unknown as NonNullable<Window["__TAURI_INTERNALS"]>["invoke"],
    };
    initTauriDesktopBridge();

    await expect(hydrateFromDesktopDisk()).rejects.toThrow("SQLite read failed");
  });

  it("confirms native shutdown only after the final local backup succeeds", async () => {
    const commands: string[] = [];
    const invoke = vi.fn(async (command: string) => {
      commands.push(command);
      if (command === "save_store_data") return { ok: true };
      if (command === "save_backup") return { ok: true, filePath: "backup.json" };
      return undefined;
    });

    window.__TAURI_INTERNALS__ = {
      invoke: invoke as unknown as NonNullable<Window["__TAURI_INTERNALS"]>["invoke"],
    };
    initTauriDesktopBridge();
    localStorage.setItem("liv:invoice", "latest");

    window.dispatchEvent(new Event("liv:desktop-close-requested"));
    for (
      let attempt = 0;
      attempt < 20 && !commands.includes("confirm_desktop_close");
      attempt += 1
    ) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    expect(commands).toEqual([
      "save_store_data",
      "save_store_data",
      "save_backup",
      "confirm_desktop_close",
    ]);
  });

  it("does not create a backup when the SQLite save fails", async () => {
    const invoke = vi.fn(async (command: string) => {
      if (command === "save_store_data") return { ok: false };
      if (command === "save_backup") return { ok: true, filePath: "backup.json" };
      return undefined;
    });

    window.__TAURI_INTERNALS__ = {
      invoke: invoke as unknown as NonNullable<Window["__TAURI_INTERNALS"]>["invoke"],
    };
    initTauriDesktopBridge();

    localStorage.setItem("liv:invoice", "invoice");
    await expect(triggerDesktopBackup("manual")).resolves.toEqual({ ok: false });
    expect(invoke).not.toHaveBeenCalledWith("save_backup", expect.anything());
  });

  it("forces pending and current data to disk before allowing shutdown", async () => {
    vi.useFakeTimers();
    const savedSnapshots: Record<string, string>[] = [];
    const invoke = vi.fn(async (command: string, args?: Record<string, unknown>) => {
      if (command === "save_store_data") {
        savedSnapshots.push(args?.snapshot as Record<string, string>);
        return { ok: true };
      }
      return undefined;
    });

    window.__TAURI_INTERNALS__ = {
      invoke: invoke as unknown as NonNullable<Window["__TAURI_INTERNALS"]>["invoke"],
    };
    initTauriDesktopBridge();

    localStorage.setItem("liv:invoice", "saved");
    localStorage.setItem("liv-pos-cart:active", "cart");
    const queuedWrite = syncSnapshotToDesktopDisk();

    await expect(flushSnapshotToDesktopDisk()).resolves.toBe(true);
    await expect(queuedWrite).resolves.toBe(true);
    expect(savedSnapshots.at(-1)).toMatchObject({
      "liv:invoice": "saved",
      "liv-pos-cart:active": "cart",
    });
  });
});
