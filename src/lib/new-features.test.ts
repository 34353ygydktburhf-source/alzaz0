import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LivAiEngine } from "@/lib/ai/engine";
import { getPermittedAiCapabilities } from "@/lib/ai/permissions";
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
import { getAppInstallDay, getPeriodRange } from "@/lib/reports-data";
import { detectSocialPlatformFromText, SOCIAL_PLATFORMS } from "@/lib/social-links";

describe("Comprehensive Update Features", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("keeps '30d' (rolling 30 days) distinct from 'month' (start of current calendar month)", () => {
    const r7 = getPeriodRange("7d");
    const r30 = getPeriodRange("30d");
    const rMonth = getPeriodRange("month");
    expect(r7.from <= r7.to).toBe(true);
    expect(r30.from < r30.to).toBe(true);
    expect(rMonth.from.endsWith("-01")).toBe(true);
    expect(r30.from).not.toBe(rMonth.from);
  });

  it("enforces real encrypted local account registration, password login, and admin password update", async () => {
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

  it("creates employee login accounts from the owner session and blocks disabled users", async () => {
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

    setLocalAccountActive(employee.id, false);
    expect(getLocalAccounts().find((account) => account.id === employee.id)?.isActive).toBe(false);
    logoutMock();
    await expect(loginLocalAccount("cashier@store.com", "secure-pass-2")).rejects.toThrow(
      "هذا الحساب موقوف",
    );

    await loginLocalAccount("owner@store.com", "secure-pass-1");
    setLocalAccountActive(employee.id, true);
    logoutMock();
    await expect(loginLocalAccount("cashier@store.com", "secure-pass-2")).resolves.toMatchObject({
      role: "cashier",
      email: "cashier@store.com",
    });
  });

  it("prioritizes WhatsApp and Telegram and respects open POS invoice before launching from AI", async () => {
    expect(SOCIAL_PLATFORMS[0]?.id).toBe("whatsapp");
    expect(SOCIAL_PLATFORMS[1]?.id).toBe("telegram");
    expect(detectSocialPlatformFromText("افتح واتساب")?.id).toBe("whatsapp");
    expect(detectSocialPlatformFromText("تليجرام")?.id).toBe("telegram");

    const engine = new LivAiEngine({ queryClient: new QueryClient() });
    const openSpy = vi.fn();

    // With open invoice in cart -> waits/blocks
    const blocked = await engine.processMessage({
      message: "واتساب",
      appContext: {
        route: "/pos",
        module: "pos",
        pageTitle: "نقطة البيع",
        staff: {
          id: "u1",
          fullName: "أحمد",
          primaryRole: "cashier",
          roles: ["cashier"],
          permittedCapabilities: getPermittedAiCapabilities(["cashier"]),
        },
        activeSlice: {
          module: "pos",
          pageTitle: "نقطة البيع",
          activeInvoice: {
            shiftId: "s1",
            itemCount: 1,
            lines: [{ productId: "p1", name: "قهوة", unit: "كجم", price: 100, quantity: 1 }],
            subtotal: 100,
            discount: null,
            discountValue: 0,
            total: 100,
          },
          updatedAt: Date.now(),
        },
        isOnline: false,
        capturedAt: Date.now(),
      },
      actionBridge: { openSocialPlatform: openSpy },
    });
    expect(blocked.reply).toContain("فاتورة مفتوحة");
    expect(openSpy).not.toHaveBeenCalled();

    // Without open invoice -> launches platform
    const opened = await engine.processMessage({
      message: "تليجرام",
      appContext: {
        route: "/dashboard",
        module: "dashboard",
        pageTitle: "لوحة التحكم",
        staff: {
          id: "u1",
          fullName: "أحمد",
          primaryRole: "admin",
          roles: ["admin"],
          permittedCapabilities: getPermittedAiCapabilities(["admin"]),
        },
        activeSlice: null,
        isOnline: false,
        capturedAt: Date.now(),
      },
      actionBridge: { openSocialPlatform: openSpy },
    });
    expect(opened.ok).toBe(true);
    expect(openSpy).toHaveBeenCalledWith("telegram");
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
