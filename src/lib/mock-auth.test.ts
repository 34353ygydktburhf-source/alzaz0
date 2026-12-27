import { beforeEach, describe, expect, it } from "vitest";
import {
  createLocalStaffAccount,
  getLocalAccounts,
  getStoredMockUser,
  loginLocalAccount,
  logoutMock,
  registerLocalAccount,
  setLocalAccountActive,
  setStoredMockUser,
  updateLocalAccountPassword,
} from "./mock-auth";

describe("local account authentication", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("does not create a desktop owner session when no account exists", () => {
    expect(getStoredMockUser()).toBeNull();
  });

  it("fails closed when the local account store contains corrupt JSON", () => {
    localStorage.setItem("liv:local-accounts-v1", "{not-json");
    sessionStorage.setItem("liv:mock-auth-user", JSON.stringify({
      id: "owner",
      email: "owner@test.local",
      fullName: "Owner",
      role: "admin",
    }));
    expect(() => getLocalAccounts()).toThrow("بيانات حسابات الدخول تالفة");
    expect(() => getStoredMockUser()).toThrow("بيانات حسابات الدخول تالفة");
  });

  it("fails closed when the account store contains an invalid record", () => {
    localStorage.setItem("liv:local-accounts-v1", JSON.stringify([{ id: "owner", role: "admin" }]));
    expect(() => getLocalAccounts()).toThrow("غير صالح");
  });

  it("requires the first local account to be the owner", async () => {
    await expect(registerLocalAccount({ fullName: "Cashier", email: "cashier@test.local", password: "StrongPass123", role: "cashier" })).rejects.toThrow("يجب أن يكون حساب المالك");
    expect(getLocalAccounts()).toHaveLength(0);
  });

  it("creates an owner account and stores its session only for the current session", async () => {
    const owner = await registerLocalAccount({ fullName: "Store Owner", email: "owner@test.local", password: "StrongPass123", role: "admin" });
    expect(getStoredMockUser()).toEqual(owner);
    expect(sessionStorage.getItem("liv:mock-auth-user")).not.toBeNull();
    expect(localStorage.getItem("liv:mock-auth-user")).toBeNull();
  });

  it("rejects a forged session that has no matching local account", () => {
    sessionStorage.setItem("liv:mock-auth-user", JSON.stringify({ id: "forged", email: "x@test.local", fullName: "Owner", role: "admin" }));
    expect(getStoredMockUser()).toBeNull();
    expect(sessionStorage.getItem("liv:mock-auth-user")).toBeNull();
  });

  it("rejects a session whose role was edited after login", async () => {
    await registerLocalAccount({ fullName: "Store Owner", email: "owner@test.local", password: "StrongPass123", role: "admin" });
    const current = JSON.parse(sessionStorage.getItem("liv:mock-auth-user") ?? "{}") as Record<string, unknown>;
    sessionStorage.setItem("liv:mock-auth-user", JSON.stringify({ ...current, role: "cashier" }));
    expect(getStoredMockUser()).toBeNull();
  });

  it("authenticates using the account password and clears the session on logout", async () => {
    await registerLocalAccount({ fullName: "Store Owner", email: "owner@test.local", password: "StrongPass123", role: "admin" });
    logoutMock();
    await expect(loginLocalAccount("owner@test.local", "wrong-password")).rejects.toThrow("كلمة المرور غير صحيحة");
    const user = await loginLocalAccount("owner@test.local", "StrongPass123");
    expect(getStoredMockUser()).toEqual(user);
    logoutMock();
    expect(getStoredMockUser()).toBeNull();
  });

  it("requires an authenticated owner before changing another account password", async () => {
    await registerLocalAccount({ fullName: "Store Owner", email: "owner@test.local", password: "StrongPass123", role: "admin" });
    const staff = await createLocalStaffAccount({ fullName: "Cashier", email: "cashier@test.local", password: "CashierPass123", role: "cashier" });
    await updateLocalAccountPassword(staff.id, "ChangedPass123");
    logoutMock();
    await expect(updateLocalAccountPassword(staff.id, "ChangedAgain123")).rejects.toThrow("متاح لحساب المالك");
  });

  it("invalidates a session when the matching account is disabled", async () => {
    await registerLocalAccount({ fullName: "Store Owner", email: "owner@test.local", password: "StrongPass123", role: "admin" });
    const staff = await createLocalStaffAccount({ fullName: "Cashier", email: "cashier@test.local", password: "CashierPass123", role: "cashier" });
    await setLocalAccountActive(staff.id, false);
    setStoredMockUser(null);
    await expect(loginLocalAccount("cashier@test.local", "CashierPass123")).rejects.toThrow("هذا الحساب موقوف");
  });
});
