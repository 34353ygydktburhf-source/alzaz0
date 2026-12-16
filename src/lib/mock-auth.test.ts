import { beforeEach, describe, expect, it } from "vitest";
import {
  ensureDesktopMockUser,
  getStoredMockUser,
  loginAsMockRole,
  logoutMock,
  PRESET_PROFILES,
} from "./mock-auth";

describe("mock auth system", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("starts with no user logged in", () => {
    expect(getStoredMockUser()).toBeNull();
  });

  it("can log in as admin (مالك)", () => {
    const user = loginAsMockRole("admin");
    expect(user.role).toBe("admin");
    expect(user.fullName).toBe(PRESET_PROFILES.admin.name);
    expect(getStoredMockUser()?.role).toBe("admin");
  });

  it("can log in as manager (مدير)", () => {
    const user = loginAsMockRole("manager");
    expect(user.role).toBe("manager");
    expect(user.fullName).toBe(PRESET_PROFILES.manager.name);
    expect(getStoredMockUser()?.role).toBe("manager");
  });

  it("can log in as cashier (كاشير)", () => {
    const user = loginAsMockRole("cashier");
    expect(user.role).toBe("cashier");
    expect(user.fullName).toBe(PRESET_PROFILES.cashier.name);
    expect(getStoredMockUser()?.role).toBe("cashier");
  });

  it("supports custom name and email", () => {
    const user = loginAsMockRole("cashier", "علي حسن", "ali@test.com");
    expect(user.role).toBe("cashier");
    expect(user.fullName).toBe("علي حسن");
    expect(user.email).toBe("ali@test.com");
    expect(getStoredMockUser()?.fullName).toBe("علي حسن");
  });

  it("can logout correctly", () => {
    loginAsMockRole("admin");
    expect(getStoredMockUser()).not.toBeNull();
    logoutMock();
    expect(getStoredMockUser()).toBeNull();
  });

  it("creates an admin session when desktop login is bypassed", () => {
    expect(ensureDesktopMockUser()).toMatchObject({
      role: "admin",
      fullName: PRESET_PROFILES.admin.name,
    });
  });

  it("preserves an existing session when desktop login is bypassed", () => {
    const existing = loginAsMockRole("cashier");
    expect(ensureDesktopMockUser()).toEqual(existing);
  });
});
