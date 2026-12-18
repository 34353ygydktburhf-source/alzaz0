import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applyLocalStoreSnapshot,
  flushSnapshotToDesktopDisk,
  hydrateFromDesktopDisk,
  initTauriDesktopBridge,
  syncSnapshotToDesktopDisk,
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
    expect(localStorage.getItem("liv-pos-cart:active-session")).toBe(
      JSON.stringify({ items: [] }),
    );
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
    expect(vi.getTimerCount()).toBe(0);
  });
});
