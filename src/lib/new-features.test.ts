import { beforeEach, describe, expect, it } from "vitest";

import { formatInvoiceShareText } from "@/lib/invoice-share";
import {
  createLocalStaffAccount,
  getLocalAccounts,
  loginLocalAccount,
  logoutMock,
  registerLocalAccount,
  setLocalAccountActive,
  updateLocalAccountPassword,
} from "@/lib/mock-auth";
import { getPeriodRange } from "@/lib/reports-data";
import { detectSocialPlatformFromText, SOCIAL_PLATFORMS } from "@/lib/social-links";

describe("Core application features", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("keeps rolling 30 days distinct from the current calendar month", () => {
    const range7d = getPeriodRange("7d");
    const range30d = getPeriodRange("30d");
    const month = getPeriodRange("month");

    expect(range7d.from <= range7d.to).toBe(true);
    expect(range30d.from < range30d.to).toBe(true);
    expect(month.from.endsWith("-01")).toBe(true);
    expect(range30d.from).not.toBe(month.from);
  });

  it("registers an owner, verifies passwords, and upgrades the password", async () => {
    const created = await registerLocalAccount({
      fullName: "أحمد المالك",
      email: "owner@store.com",
      password: "secret123",
      role: "admin",
    });
    expect(created.email).toBe("owner@store.com");
    expect(getLocalAccounts()).toHaveLength(1);

    logoutMock();
    await expect(loginLocalAccount("owner@store.com", "wrong")).rejects.toThrow();

    const loggedIn = await loginLocalAccount("owner@store.com", "secret123");
    expect(loggedIn.fullName).toBe("أحمد المالك");

    await updateLocalAccountPassword(created.id, "newpass456");
    logoutMock();
    await expect(loginLocalAccount("owner@store.com", "secret123")).rejects.toThrow();
    const relogged = await loginLocalAccount("owner@store.com", "newpass456");
    expect(relogged.id).toBe(created.id);
  });

  it("restricts public registration to the initial owner account", async () => {
    await registerLocalAccount({
      fullName: "المالك",
      email: "owner@store.com",
      password: "secure-pass-1",
      role: "admin",
    });

    await expect(
      registerLocalAccount({
        fullName: "موظف",
        email: "staff@store.com",
        password: "secure-pass-2",
        role: "cashier",
      }),
    ).rejects.toThrow("التسجيل العام مغلق");
  });

  it("provisions employee accounts only from the owner session and respects disabled status", async () => {
    await registerLocalAccount({
      fullName: "المالك",
      email: "owner@store.com",
      password: "secure-pass-1",
      role: "admin",
    });

    const employee = await createLocalStaffAccount({
      fullName: "موظف المبيعات",
      email: "cashier@store.com",
      password: "secure-pass-2",
      role: "cashier",
    });
    expect(employee.isActive).toBe(true);

    await setLocalAccountActive(employee.id, false);
    expect(getLocalAccounts().find((account) => account.id === employee.id)?.isActive).toBe(false);
    logoutMock();
    await expect(loginLocalAccount("cashier@store.com", "secure-pass-2")).rejects.toThrow(
      "هذا الحساب موقوف",
    );

    await loginLocalAccount("owner@store.com", "secure-pass-1");
    await setLocalAccountActive(employee.id, true);
    logoutMock();
    await expect(loginLocalAccount("cashier@store.com", "secure-pass-2")).resolves.toMatchObject({
      role: "cashier",
      email: "cashier@store.com",
    });
  });

  it("recognizes social platforms from explicit text", () => {
    expect(SOCIAL_PLATFORMS[0]?.id).toBe("whatsapp");
    expect(SOCIAL_PLATFORMS[1]?.id).toBe("telegram");
    expect(detectSocialPlatformFromText("افتح واتساب")?.id).toBe("whatsapp");
    expect(detectSocialPlatformFromText("تليجرام")?.id).toBe("telegram");
  });

  it("formats shareable Arabic invoice text cleanly", () => {
    const text = formatInvoiceShareText({
      storeName: "متجر النور",
      invoiceNo: 1055,
      createdAt: "2026-12-02T12:00:00Z",
      customerName: "سعيد",
      methodLabel: "نقدي",
      lines: [{ name: "قهوة تركي", quantity: 2, price: 150, unit: "علبة" }],
      subtotal: 300,
      discount: 20,
      total: 280,
      paid: 300,
      change: 20,
    });
    expect(text).toContain("#1055");
    expect(text).toContain("قهوة تركي");
    expect(text).toContain("280");
  });
});
