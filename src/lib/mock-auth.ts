import { runLocalStoreTransaction, syncSnapshotToDesktopDisk } from "@/lib/desktop-bridge";
import type { AppRole } from "@/lib/navigation";

export interface MockUser {
  id: string;
  email: string;
  fullName: string;
  role: AppRole;
}

export interface PresetProfile {
  role: AppRole;
  label: string;
  name: string;
  email: string;
  id: string;
  description: string;
  color: string;
}

export interface LocalAccountPublic {
  id: string;
  fullName: string;
  email: string;
  role: AppRole;
  createdAt: string;
  isActive: boolean;
}

interface StoredLocalAccount extends Omit<LocalAccountPublic, "isActive"> {
  /** Missing on legacy accounts; treated as active during migration. */
  isActive?: boolean;
  salt: string;
  passwordHash: string;
}

export const PRESET_PROFILES: Record<AppRole, PresetProfile> = {
  admin: {
    role: "admin",
    label: "مالك",
    name: "المالك",
    email: "owner@liv.com",
    id: "00000000-0000-0000-0000-000000000001",
    description: "صلاحيات كاملة للمتجر (الموظفون، الأدوار، الإعدادات، وكلمات المرور)",
    color: "bg-amber-500/10 text-amber-600 border-amber-500/20",
  },
  manager: {
    role: "manager",
    label: "مدير",
    name: "المدير",
    email: "manager@liv.com",
    id: "00000000-0000-0000-0000-000000000002",
    description: "إدارة المخزون، المنتجات، الموردين، المصروفات، والمبيعات",
    color: "bg-blue-500/10 text-blue-600 border-blue-500/20",
  },
  cashier: {
    role: "cashier",
    label: "كاشير",
    name: "الكاشير",
    email: "cashier@liv.com",
    id: "00000000-0000-0000-0000-000000000003",
    description: "شاشة نقطة البيع (POS)، الفواتير، المرتجعات، والعملاء",
    color: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20",
  },
};

const STORAGE_KEY = "liv:mock-auth-user";
const ACCOUNTS_KEY = "liv:local-accounts-v1";
const REMEMBER_LOGIN_KEY = "liv:remembered-login-v1";
const AUTH_EVENT = "liv:mock-auth-change";
const PBKDF2_ITERATIONS = 600_000;
const LEGACY_PBKDF2_ITERATIONS = 100_000;

function generateSalt(): string {
  if (typeof crypto === "undefined" || typeof crypto.getRandomValues !== "function") {
    throw new Error("يتطلب إنشاء الحساب مولّد أرقام عشوائية آمنًا على هذا الجهاز.");
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function legacyHashPassword(password: string, salt: string): Promise<string> {
  const input = `${salt}::${password}::liv-cashier-v1`;
  if (typeof crypto !== "undefined" && crypto.subtle) {
    let data = new TextEncoder().encode(input);
    for (let i = 0; i < 128; i += 1) {
      const digest = await crypto.subtle.digest("SHA-256", data);
      data = new Uint8Array(digest);
    }
    return Array.from(data, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `h${(h >>> 0).toString(16)}`;
}

/** PBKDF2-SHA256 with a per-account cryptographically random salt. */
export async function hashPassword(password: string, salt: string): Promise<string> {
  if (typeof crypto === "undefined" || !crypto.subtle) {
    throw new Error("التشفير الآمن لكلمات المرور غير متاح على هذا الجهاز.");
  }
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), { name: "PBKDF2" }, false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({
    name: "PBKDF2",
    salt: new TextEncoder().encode(salt + "::liv-cashier-v1"),
    iterations: PBKDF2_ITERATIONS,
    hash: "SHA-256",
  }, material, 256);
  const hex = Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, "0")).join("");
  return "pbkdf2$" + PBKDF2_ITERATIONS + "$" + hex;
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

async function derivePbkdf2(password: string, salt: string, iterations: number): Promise<string> {
  if (typeof crypto === "undefined" || !crypto.subtle) throw new Error("التشفير الآمن غير متاح.");
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), { name: "PBKDF2" }, false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({
    name: "PBKDF2",
    salt: new TextEncoder().encode(salt + "::liv-cashier-v1"),
    iterations,
    hash: "SHA-256",
  }, material, 256);
  return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function verifyPassword(password: string, salt: string, storedHash: string): Promise<boolean> {
  if (storedHash.startsWith("pbkdf2$")) {
    const parts = storedHash.split("$");
    const hasIterationCount = parts.length === 3;
    const iterations = hasIterationCount ? Number(parts[1]) : LEGACY_PBKDF2_ITERATIONS;
    const expected = hasIterationCount ? parts[2] : parts[1];
    if (!Number.isSafeInteger(iterations) || iterations < LEGACY_PBKDF2_ITERATIONS || iterations > 2_000_000 || !expected || !/^[a-f0-9]{64}$/i.test(expected)) return false;
    return constantTimeEqual(await derivePbkdf2(password, salt, iterations), expected);
  }
  return constantTimeEqual(await legacyHashPassword(password, salt), storedHash);
}

function readAccountsRaw(): StoredLocalAccount[] {
  if (typeof window === "undefined") return [];

  let raw: string | null;
  try {
    raw = localStorage.getItem(ACCOUNTS_KEY);
  } catch (error) {
    throw new Error("تعذر قراءة حسابات الدخول المحلية؛ تم إيقاف تسجيل الدخول والتسجيل الجديد لحماية الحسابات.", { cause: error });
  }
  if (raw === null) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error("بيانات حسابات الدخول تالفة أو غير مكتملة. لا تنشئ حسابًا جديدًا؛ استعد نسخة سليمة أو اطلب فحص قاعدة البيانات.", { cause: error });
  }

  if (!Array.isArray(parsed)) {
    throw new Error("تنسيق سجل حسابات الدخول غير صالح. تم إيقاف التسجيل والدخول لحماية بيانات الحسابات.");
  }

  const valid = parsed.every((entry): entry is StoredLocalAccount => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
    const account = entry as Record<string, unknown>;
    return (
      typeof account.id === "string" && account.id.trim().length > 0 &&
      typeof account.fullName === "string" && account.fullName.trim().length > 0 &&
      typeof account.email === "string" && account.email.trim().length > 0 &&
      (account.role === "admin" || account.role === "manager" || account.role === "cashier") &&
      typeof account.createdAt === "string" && account.createdAt.length > 0 &&
      typeof account.salt === "string" && account.salt.length > 0 &&
      typeof account.passwordHash === "string" && account.passwordHash.length > 0 &&
      (account.isActive === undefined || typeof account.isActive === "boolean")
    );
  });

  if (!valid) {
    throw new Error("سجل حسابات الدخول غير صالح أو غير مكتمل. تم إيقاف الدخول والتسجيل بدل تجاهل الحسابات أو استبدالها.");
  }
  return parsed;
}

function writeAccountsRaw(list: StoredLocalAccount[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(list));
    void syncSnapshotToDesktopDisk();
  } catch (error) {
    throw new Error("تعذر حفظ حسابات الدخول على هذا الجهاز.", { cause: error });
  }
}

function toPublicLocalAccount(account: StoredLocalAccount): LocalAccountPublic {
  return {
    id: account.id,
    fullName: account.fullName,
    email: account.email,
    role: account.role,
    createdAt: account.createdAt,
    isActive: account.isActive !== false,
  };
}

export function getLocalAccounts(): LocalAccountPublic[] {
  return readAccountsRaw().map(toPublicLocalAccount);
}

export function getLocalAccountByEmail(email: string): LocalAccountPublic | null {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;
  const account = readAccountsRaw().find((entry) => entry.email.toLowerCase() === normalized);
  return account ? toPublicLocalAccount(account) : null;
}

export const ROLE_ACCOUNT_LIMITS: Record<AppRole, number | null> = {
  admin: 1,
  manager: 2,
  cashier: null,
};

export function getRoleAccountCounts(): Record<AppRole, number> {
  const counts: Record<AppRole, number> = { admin: 0, manager: 0, cashier: 0 };
  for (const a of readAccountsRaw()) {
    counts[a.role] = (counts[a.role] ?? 0) + 1;
  }
  return counts;
}

export function canRegisterRole(role: AppRole): boolean {
  const limit = ROLE_ACCOUNT_LIMITS[role];
  if (limit === null) return true;
  return getRoleAccountCounts()[role] < limit;
}

export function hasAnyLocalAccount(): boolean {
  return readAccountsRaw().length > 0;
}

export async function registerLocalAccount(input: {
  fullName: string;
  email: string;
  password: string;
  role: AppRole;
}): Promise<MockUser> {
  const fullName = input.fullName.trim();
  const email = input.email.trim().toLowerCase();
  if (!fullName) throw new Error("يرجى إدخال الاسم الكامل.");
  if (!email) throw new Error("يرجى إدخال البريد الإلكتروني أو اسم المستخدم.");
  if (input.password.length < 8) throw new Error("كلمة المرور يجب أن تكون 8 أحرف على الأقل.");

  const accounts = readAccountsRaw();
  if (accounts.length > 0) {
    throw new Error("التسجيل العام مغلق بعد إنشاء حساب المالك الأول. اطلب من المالك إنشاء حساب الموظف.");
  }
  if (input.role !== "admin") {
    throw new Error("يجب أن يكون حساب المالك هو أول حساب في النظام.");
  }
  if (accounts.some((a) => a.email.toLowerCase() === email)) {
    throw new Error("هذا البريد الإلكتروني مسجل بالفعل.");
  }
  const roleLimit = ROLE_ACCOUNT_LIMITS[input.role];
  if (roleLimit !== null) {
    const existingCount = accounts.filter((a) => a.role === input.role).length;
    if (existingCount >= roleLimit) {
      if (input.role === "admin") {
        throw new Error("يوجد حساب مالك واحد مسجل بالفعل. لا يمكن إنشاء حساب مالك ثانٍ.");
      }
      throw new Error(`تم الوصول للحد الأقصى لحسابات المدير (${roleLimit} حسابات فقط).`);
    }
  }

  const salt = generateSalt();
  const passwordHash = await hashPassword(input.password, salt);
  const record: StoredLocalAccount = {
    id: `acc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    fullName,
    email,
    role: "admin",
    isActive: true,
    salt,
    passwordHash,
    createdAt: new Date().toISOString(),
  };

  const session: MockUser = {
    id: record.id,
    email: record.email,
    fullName: record.fullName,
    role: record.role,
  };
  await runLocalStoreTransaction(() => {
    writeAccountsRaw([...accounts, record]);
    setStoredMockUser(session);
  });
  return session;
}

/** Only the authenticated owner can provision manager and cashier login accounts. */
export async function createLocalStaffAccount(input: {
  fullName: string;
  email: string;
  password: string;
  role: "manager" | "cashier";
}): Promise<LocalAccountPublic> {
  const actor = requireAuthenticatedLocalOwner();

  const fullName = input.fullName.trim();
  const email = input.email.trim().toLowerCase();
  if (!fullName) throw new Error("اسم الموظف مطلوب.");
  if (!email) throw new Error("البريد الإلكتروني أو اسم المستخدم مطلوب.");
  if (input.password.length < 8) throw new Error("كلمة المرور يجب أن تكون 8 أحرف على الأقل.");
  if (readAccountsRaw().some((account) => account.email.toLowerCase() === email)) {
    throw new Error("هذا البريد الإلكتروني مرتبط بحساب دخول بالفعل.");
  }
  if (!canRegisterRole(input.role)) {
    throw new Error("تم الوصول للحد الأقصى لحسابات المدير.");
  }

  const salt = generateSalt();
  const record: StoredLocalAccount = {
    id: `acc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    fullName,
    email,
    role: input.role,
    isActive: true,
    salt,
    passwordHash: await hashPassword(input.password, salt),
    createdAt: new Date().toISOString(),
  };
  await runLocalStoreTransaction(() => writeAccountsRaw([...readAccountsRaw(), record]));
  return toPublicLocalAccount(record);
}

/** Updates the login identity without changing or replacing the current auth provider. */
export async function updateLocalAccountProfile(
  accountId: string,
  updates: { fullName: string; email: string; role: "admin" | "manager" | "cashier" },
): Promise<LocalAccountPublic> {
  const actor = requireAuthenticatedLocalOwner();
  const accounts = readAccountsRaw();
  const index = accounts.findIndex((account) => account.id === accountId);
  const existing = accounts[index];
  if (!existing) throw new Error("حساب الدخول المرتبط بهذا الموظف غير موجود.");

  const fullName = updates.fullName.trim();
  const email = updates.email.trim().toLowerCase();
  if (!fullName) throw new Error("اسم الموظف مطلوب.");
  if (!email) throw new Error("البريد الإلكتروني أو اسم المستخدم مطلوب.");
  if (accounts.some((account) => account.id !== accountId && account.email.toLowerCase() === email)) {
    throw new Error("هذا البريد الإلكتروني مستخدم في حساب آخر.");
  }
  if (existing.role === "admin" && updates.role !== "admin") {
    throw new Error("لا يمكن تغيير دور حساب المالك الرئيسي.");
  }
  if (existing.role !== "admin" && updates.role === "admin") {
    throw new Error("لا يمكن ترقية موظف إلى مالك من شاشة الموظفين.");
  }
  if (existing.role !== updates.role && !canRegisterRole(updates.role)) {
    throw new Error("تم الوصول للحد الأقصى لحسابات هذا الدور.");
  }

  const updated: StoredLocalAccount = { ...existing, fullName, email, role: updates.role };
  accounts[index] = updated;
  await runLocalStoreTransaction(() => {
    writeAccountsRaw(accounts);
    if (actor.id === accountId) {
      setStoredMockUser({ id: accountId, fullName, email, role: updates.role });
    }
  });
  return toPublicLocalAccount(updated);
}

/** Soft-disables an account so its login is blocked while historical records remain intact. */
export async function setLocalAccountActive(accountId: string, isActive: boolean): Promise<LocalAccountPublic> {
  const actor = requireAuthenticatedLocalOwner();
  if (actor.id === accountId && !isActive) {
    throw new Error("لا يمكن إيقاف حساب المالك النشط حالياً.");
  }

  const accounts = readAccountsRaw();
  const index = accounts.findIndex((account) => account.id === accountId);
  const existing = accounts[index];
  if (!existing) throw new Error("حساب الدخول المرتبط بهذا الموظف غير موجود.");
  if (existing.role === "admin" && !isActive) {
    throw new Error("لا يمكن إيقاف حساب المالك الرئيسي.");
  }

  const updated: StoredLocalAccount = { ...existing, isActive };
  accounts[index] = updated;
  await runLocalStoreTransaction(() => writeAccountsRaw(accounts));
  return toPublicLocalAccount(updated);
}

export async function loginLocalAccount(
  emailOrUsername: string,
  password: string,
  options?: { remember?: boolean },
): Promise<MockUser> {
  const email = emailOrUsername.trim().toLowerCase();
  if (!email || !password) throw new Error("يرجى إدخال البريد وكلمة المرور.");

  const accounts = readAccountsRaw();
  const idx = accounts.findIndex((a) => a.email.toLowerCase() === email);
  const account = idx !== -1 ? accounts[idx] : undefined;
  if (!account) {
    throw new Error("الحساب غير موجود. تأكد من البريد أو أنشئ حساباً جديداً.");
  }

  if (account.isActive === false) {
    throw new Error("هذا الحساب موقوف حالياً. تواصل مع مالك النظام لإعادة تفعيله.");
  }

  const valid = await verifyPassword(password, account.salt, account.passwordHash);
  if (!valid) {
    throw new Error("كلمة المرور غير صحيحة.");
  }

  // Upgrade legacy hashes and older PBKDF2 parameters after successful verification.
  if (!account.passwordHash.startsWith("pbkdf2$" + PBKDF2_ITERATIONS + "$")) {
    const upgraded = await hashPassword(password, account.salt);
    if (upgraded.startsWith("pbkdf2$")) {
      accounts[idx] = { ...account, passwordHash: upgraded };
      await runLocalStoreTransaction(() => writeAccountsRaw(accounts));
    }
  }

  const remember = options?.remember ?? true;
  saveRememberedLogin(account.email, remember);

  const session: MockUser = {
    id: account.id,
    email: account.email,
    fullName: account.fullName,
    role: account.role,
  };
  setStoredMockUser(session, remember);
  return session;
}

export function getRememberedLogin(): { email: string; remember: boolean } {
  if (typeof window === "undefined") return { email: "", remember: true };
  try {
    const raw = localStorage.getItem(REMEMBER_LOGIN_KEY);
    if (!raw) return { email: "", remember: true };
    const parsed = JSON.parse(raw) as { email?: string; remember?: boolean };
    return {
      email: typeof parsed.email === "string" ? parsed.email : "",
      remember: parsed.remember !== false,
    };
  } catch {
    return { email: "", remember: true };
  }
}

export function saveRememberedLogin(email: string, remember: boolean) {
  if (typeof window === "undefined") return;
  try {
    if (!remember) {
      localStorage.setItem(REMEMBER_LOGIN_KEY, JSON.stringify({ email: "", remember: false }));
    } else {
      localStorage.setItem(
        REMEMBER_LOGIN_KEY,
        JSON.stringify({ email: email.trim(), remember: true }),
      );
    }
    void syncSnapshotToDesktopDisk();
  } catch {
    // ignore storage errors
  }
}

export async function updateLocalAccountPassword(
  accountId: string,
  newPassword: string,
): Promise<void> {
  requireAuthenticatedLocalOwner();
  if (newPassword.length < 8) {
    throw new Error("كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل.");
  }
  const accounts = readAccountsRaw();
  const idx = accounts.findIndex((a) => a.id === accountId);
  if (idx === -1) throw new Error("الحساب غير موجود.");

  const salt = generateSalt();
  const passwordHash = await hashPassword(newPassword, salt);
  const existing = accounts[idx]!;
  accounts[idx] = { ...existing, salt, passwordHash };
  await runLocalStoreTransaction(() => writeAccountsRaw(accounts));
}

export function getStoredMockUser(): MockUser | null {
  if (typeof window === "undefined") return null;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    throw new Error("تعذر تنظيف جلسة الدخول القديمة من التخزين المحلي.");
  }

  let stored: string | null;
  try {
    stored = sessionStorage.getItem(STORAGE_KEY);
  } catch (error) {
    throw new Error("تعذر قراءة جلسة الدخول الحالية.", { cause: error });
  }
  if (!stored) return null;

  let parsed: Partial<MockUser>;
  try {
    parsed = JSON.parse(stored) as Partial<MockUser>;
  } catch {
    sessionStorage.removeItem(STORAGE_KEY);
    return null;
  }

  if (
    typeof parsed.id !== "string" ||
    typeof parsed.email !== "string" ||
    typeof parsed.fullName !== "string" ||
    (parsed.role !== "admin" && parsed.role !== "manager" && parsed.role !== "cashier")
  ) {
    sessionStorage.removeItem(STORAGE_KEY);
    return null;
  }

  // Do not swallow an invalid/corrupt account store as an absent session:
  // doing so could re-enable first-owner registration or hide account loss.
  const account = readAccountsRaw().find((entry) => entry.id === parsed.id);
  if (
    !account ||
    account.isActive === false ||
    account.email !== parsed.email ||
    account.fullName !== parsed.fullName ||
    account.role !== parsed.role
  ) {
    sessionStorage.removeItem(STORAGE_KEY);
    return null;
  }

  return {
    id: account.id,
    email: account.email,
    fullName: account.fullName,
    role: account.role,
  };
}

export function setStoredMockUser(user: MockUser | null, _remember = false) {
  if (typeof window === "undefined") return;
  localStorage.removeItem(STORAGE_KEY);
  if (!user) {
    sessionStorage.removeItem(STORAGE_KEY);
  } else {
    const account = readAccountsRaw().find((entry) => entry.id === user.id);
    if (!account || account.isActive === false || account.role !== user.role || account.email !== user.email || account.fullName !== user.fullName) {
      throw new Error("تعذر إنشاء جلسة لحساب غير مسجل أو غير نشط.");
    }
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(user));
  }
  window.dispatchEvent(new CustomEvent(AUTH_EVENT, { detail: user }));
}

function requireAuthenticatedLocalOwner(): MockUser {
  const actor = getStoredMockUser();
  if (!actor || actor.role !== "admin") throw new Error("هذا الإجراء متاح لحساب المالك المسجل فقط.");
  const account = readAccountsRaw().find((entry) => entry.id === actor.id);
  if (!account || account.role !== "admin" || account.isActive === false) {
    logoutMock();
    throw new Error("جلسة المالك غير صالحة. سجّل الدخول مرة أخرى.");
  }
  return actor;
}
export function logoutMock() {
  setStoredMockUser(null);
}

export function subscribeMockAuth(callback: (user: MockUser | null) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = () => callback(getStoredMockUser());
  window.addEventListener(AUTH_EVENT, handler);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener(AUTH_EVENT, handler);
    window.removeEventListener("storage", handler);
  };
}
