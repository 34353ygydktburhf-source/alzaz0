import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isLocalMode, shouldUseSupabase } from "./runtime-mode";
import { loginAsMockRole, logoutMock } from "./mock-auth";

describe("Windows local-only runtime mode", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    delete window.livDesktop;
    delete window.__TAURI_INTERNALS__;
  });

  afterEach(() => {
    delete window.livDesktop;
    delete window.__TAURI_INTERNALS__;
    logoutMock();
  });

  it("never enables Supabase when the Tauri desktop bridge is available", () => {
    window.__TAURI_INTERNALS__ = {
      invoke: vi.fn(async () => ({ ok: true })) as unknown as NonNullable<
        Window["__TAURI_INTERNALS__"]
      >["invoke"],
    };

    expect(isLocalMode()).toBe(true);
    expect(shouldUseSupabase()).toBe(false);
    expect(window.livDesktop).toBeDefined();
  });

  it("uses local data mode for a local staff session in browser development", () => {
    loginAsMockRole("manager");

    expect(isLocalMode()).toBe(true);
    expect(shouldUseSupabase()).toBe(false);
  });

  it("uses cloud mode only when neither desktop nor a local session is active", () => {
    expect(isLocalMode()).toBe(false);
    expect(shouldUseSupabase()).toBe(true);
  });
});
