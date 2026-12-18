import { beforeEach, describe, expect, it } from "vitest";
import {
  createLocalStaffAccount,
  ensureDesktopMockUser,
  getLocalAccounts,
  getStoredMockUser,
  loginAsMockRole,
  loginLocalAccount,
  logoutMock,
  registerLocalAccount,
  updateLocalAccountPassword,
  PRESET_PROFILES,
} from "./mock-auth";

describe("mock auth system", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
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

  it("limits public registration to the initial owner account", async () => {
    const owner = await registerLocalAccount({
      fullName: "مالك المتجر",
      email: "owner@test.local",
      password: "OwnerPass123",
      role: "admin",
    });

    expect(owner.role).toBe("admin");
    await expect(
      registerLocalAccount({
        fullName: "حساب غير مصرح",
        email: "other@test.local",
        password: "OtherPass123",
        role: "cashier",
      }),
    ).rejects.toThrow("بعد وجود حساب محفوظ");
  });

  it("honors the remember preference when creating the initial owner", async () => {
    const owner = await registerLocalAccount({
      fullName: "مالك المتجر",
      email: "owner-session@test.local",
      password: "OwnerPass123",
      role: "admin",
      remember: false,
    });

    expect(getStoredMockUser()).toEqual(owner);
    expect(localStorage.getItem("liv:mock-auth-user")).toBeNull();
    expect(sessionStorage.getItem("liv:mock-auth-user")).not.toBeNull();
  });

  it("does not allow public owner setup when legacy staff accounts already exist", async () => {
    localStorage.setItem(
      "liv:local-accounts-v1",
      JSON.stringify([
        {
          id: "legacy-cashier",
          fullName: "كاشير قديم",
          email: "legacy@test.local",
          role: "cashier",
          createdAt: "2025-01-01T00:00:00.000Z",
          salt: "legacy-salt",
          passwordHash: "legacy-hash",
        },
      ]),
    );

    await expect(
      registerLocalAccount({
        fullName: "حساب مستحوذ",
        email: "attacker-owner@test.local",
        password: "OwnerPass123",
        role: "admin",
      }),
    ).rejects.toThrow("بعد وجود حساب محفوظ");
  });

  it("allows only the owner to create manager and cashier login accounts", async () => {
    await registerLocalAccount({
      fullName: "مالك المتجر",
      email: "owner@test.local",
      password: "OwnerPass123",
      role: "admin",
    });

    loginAsMockRole("manager");
    await expect(
      createLocalStaffAccount({
        fullName: "موظف",
        email: "staff@test.local",
        password: "StaffPass123",
        role: "cashier",
      }),
    ).rejects.toThrow("متاح لحساب المالك فقط");

    loginAsMockRole("admin");
    const created = await createLocalStaffAccount({
      fullName: "كاشير جديد",
      email: "cashier@test.local",
      password: "CashierPass123",
      role: "cashier",
    });
    expect(created).toMatchObject({
      fullName: "كاشير جديد",
      email: "cashier@test.local",
      role: "cashier",
    });
    expect(getLocalAccounts().map((account) => account.email)).toContain("cashier@test.local");

    const loggedIn = await loginLocalAccount("cashier@test.local", "CashierPass123");
    expect(loggedIn.role).toBe("cashier");
  });

  it("requires at least eight characters for new local passwords", async () => {
    await expect(
      registerLocalAccount({
        fullName: "مالك المتجر",
        email: "owner@test.local",
        password: "1234",
        role: "admin",
      }),
    ).rejects.toThrow("8 أحرف على الأقل");
  });

  it("restricts local password administration to the owner", async () => {
    const owner = await registerLocalAccount({
      fullName: "مالك المتجر",
      email: "owner@test.local",
      password: "OwnerPass123",
      role: "admin",
    });
    const account = await createLocalStaffAccount({
      fullName: "كاشير",
      email: "cashier@test.local",
      password: "CashierPass123",
      role: "cashier",
    });

    loginAsMockRole("cashier");
    await expect(updateLocalAccountPassword(account.id, "NewPass123")).rejects.toThrow(
      "متاح لحساب المالك فقط",
    );

    loginAsMockRole("admin", owner.fullName, owner.email);
    await updateLocalAccountPassword(account.id, "NewPass123");
    await expect(loginLocalAccount("cashier@test.local", "CashierPass123")).rejects.toThrow(
      "كلمة المرور غير صحيحة",
    );
    expect((await loginLocalAccount("cashier@test.local", "NewPass123")).role).toBe("cashier");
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
