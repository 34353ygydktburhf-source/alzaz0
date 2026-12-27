import { createFileRoute, useRouter } from "@tanstack/react-router";
import {
  ArrowLeft,
  Crown,
  Eye,
  EyeOff,
  LockKeyhole,
  ShoppingCart,
  UserCheck,
  UserPlus,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { AuthLayout } from "@/components/auth/auth-layout";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  getLocalAccounts,
  getRememberedLogin,
  getStoredMockUser,
  hasAnyLocalAccount,
  loginLocalAccount,
  PRESET_PROFILES,
  getRoleAccountCounts,
  ROLE_ACCOUNT_LIMITS,
  canRegisterRole,
  registerLocalAccount,
  saveRememberedLogin,
} from "@/lib/mock-auth";
import type { AppRole } from "@/lib/navigation";
import { safeRedirectPath } from "@/lib/safe-redirect";
import { pageMeta } from "@/lib/seo";

const NEXT_KEY = "liv:auth-next";

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } =>
    typeof search["redirect"] === "string" ? { redirect: search["redirect"] } : {},
  head: () => ({
    meta: pageMeta(
      "تسجيل الدخول",
      "تسجيل الدخول أو إنشاء حساب محلي محمي بكلمة مرور في LIV Cashier",
    ),
  }),
  component: AuthPage,
});

const ROLES_LIST: AppRole[] = ["admin", "manager", "cashier"];

const ROLE_ICONS: Record<AppRole, React.ComponentType<{ className?: string }>> = {
  admin: Crown,
  manager: UserCheck,
  cashier: ShoppingCart,
};

export function AuthPage() {
  const router = useRouter();
  const search = Route.useSearch();
  const initialRemembered = useMemo(() => getRememberedLogin(), []);
  const savedAccounts = useMemo(() => getLocalAccounts(), []);
  const passwordInputRef = useRef<HTMLInputElement>(null);

  const [activeTab, setActiveTab] = useState<"login" | "register">(() =>
    hasAnyLocalAccount() ? "login" : "register",
  );
  const [loginEmail, setLoginEmail] = useState(() => initialRemembered.email);
  const [loginPassword, setLoginPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(() => initialRemembered.remember);
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regConfirm, setRegConfirm] = useState("");
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [selectedRole, setSelectedRole] = useState<AppRole>(() => {
    if (canRegisterRole("admin")) return "admin";
    if (canRegisterRole("manager")) return "manager";
    return "cashier";
  });
  const [loading, setLoading] = useState(false);

  const goNext = useCallback(
    (role?: AppRole) => {
      const stored = sessionStorage.getItem(NEXT_KEY);
      sessionStorage.removeItem(NEXT_KEY);
      const target = search.redirect ?? stored;
      const defaultRoute = role === "cashier" ? "/pos" : "/dashboard";
      void router.navigate({ href: safeRedirectPath(target) || defaultRoute, replace: true });
    },
    [router, search.redirect],
  );

  useEffect(() => {
    if (search.redirect) sessionStorage.setItem(NEXT_KEY, safeRedirectPath(search.redirect));
    const current = getStoredMockUser();
    if (current) {
      goNext(current.role);
    }
  }, [goNext, search.redirect]);

  async function handleLoginSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const user = await loginLocalAccount(loginEmail, loginPassword, { remember: rememberMe });
      toast.success(`مرحباً بك ${user.fullName}`);
      goNext(user.role);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "تعذر تسجيل الدخول.");
    } finally {
      setLoading(false);
    }
  }

  async function handleRegisterSubmit(e: FormEvent) {
    e.preventDefault();
    if (regPassword !== regConfirm) {
      toast.error("كلمتا المرور غير متطابقتين.");
      return;
    }
    setLoading(true);
    try {
      const user = await registerLocalAccount({
        fullName: regName,
        email: regEmail,
        password: regPassword,
        role: selectedRole,
      });
      saveRememberedLogin(user.email, rememberMe);
      toast.success(`تم إنشاء الحساب وتسجيل الدخول بنجاح: ${user.fullName}`);
      goNext(user.role);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "تعذر إنشاء الحساب.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout>
      <div className="space-y-2">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary-soft px-3 py-1 text-xs font-semibold text-primary">
          <LockKeyhole className="size-3.5" />
          <span>حماية محلية مشفرة لكلمات المرور</span>
        </div>
        <h1 className="text-display">تسجيل الدخول للنظام</h1>
        <p className="text-body text-muted-foreground">
          سجّل الدخول إلى حساب محفوظ على هذا الجهاز. عند الإعداد الأول، أنشئ حساب المالك الرئيسي.
        </p>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as "login" | "register")}
        className="mt-6"
        dir="rtl"
      >
        <TabsList className={`grid h-11 w-full ${savedAccounts.length === 0 ? "grid-cols-2" : "grid-cols-1"} rounded-xl bg-surface-subtle p-1`}>
          <TabsTrigger value="login" className="rounded-lg text-sm font-semibold">
            تسجيل الدخول
          </TabsTrigger>
          {savedAccounts.length === 0 && (
            <TabsTrigger value="register" className="rounded-lg text-sm font-semibold">
              إنشاء حساب المالك
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="login" className="mt-5">
          {savedAccounts.length > 0 && (
            <div className="mb-4 rounded-xl border border-border bg-surface-subtle/50 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">لدي حساب بالفعل</span>
                <span className="text-[11px] text-muted-foreground">
                  اختر حساباً محفوظاً للدخول السريع
                </span>
              </div>
              <Select
                dir="rtl"
                value={
                  savedAccounts.find(
                    (a) => a.email.toLowerCase() === loginEmail.trim().toLowerCase(),
                  )?.email ?? ""
                }
                onValueChange={(email) => {
                  setLoginEmail(email);
                  window.setTimeout(() => passwordInputRef.current?.focus(), 0);
                }}
              >
                <SelectTrigger className="h-10 w-full bg-surface text-xs font-semibold">
                  <SelectValue placeholder="اختر من الحسابات المحفوظة على هذا الجهاز..." />
                </SelectTrigger>
                <SelectContent>
                  {savedAccounts.map((acc) => {
                    const Icon = ROLE_ICONS[acc.role];
                    return (
                      <SelectItem key={acc.id} value={acc.email} className="text-xs">
                        <span className="inline-flex items-center gap-2">
                          <Icon className="size-3.5 text-primary" />
                          <span className="font-bold">{acc.fullName}</span>
                          <span className="text-muted-foreground">
                            ({PRESET_PROFILES[acc.role].label})
                          </span>
                        </span>
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>
          )}

          <form onSubmit={(e) => void handleLoginSubmit(e)} className="space-y-4">
            <FormField id="login-email" label="البريد الإلكتروني أو اسم المستخدم">
              <Input
                id="login-email"
                type="text"
                dir="ltr"
                className="text-end"
                placeholder="owner@liv.com"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                required
                autoFocus={!initialRemembered.email}
              />
            </FormField>

            <FormField id="login-password" label="كلمة المرور">
              <div className="relative">
                <Input
                  ref={passwordInputRef}
                  id="login-password"
                  type={showLoginPassword ? "text" : "password"}
                  dir="ltr"
                  className="pl-11 pr-3 text-right"
                  placeholder="••••••••"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  required
                  autoFocus={Boolean(initialRemembered.email)}
                />
                <button
                  type="button"
                  onClick={() => setShowLoginPassword((prev) => !prev)}
                  aria-label={showLoginPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
                  className="absolute inset-y-0 left-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
                >
                  {showLoginPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </FormField>

            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-muted-foreground hover:text-foreground select-none">
              <Checkbox
                checked={rememberMe}
                onCheckedChange={(checked) => setRememberMe(checked === true)}
              />
              <span>حفظ البريد الإلكتروني على هذا الجهاز</span>
            </label>

            <Button type="submit" size="lg" className="w-full mt-2" loading={loading}>
              <LockKeyhole className="size-4" />
              <span>دخول إلى التطبيق</span>
              <ArrowLeft className="size-4" />
            </Button>
          </form>
        </TabsContent>

        {savedAccounts.length === 0 && <TabsContent value="register" className="mt-5">
          <form onSubmit={(e) => void handleRegisterSubmit(e)} className="space-y-4">
            <FormField id="reg-name" label="الاسم الكامل">
              <Input
                id="reg-name"
                placeholder="مثال: أحمد المنشاوي"
                value={regName}
                onChange={(e) => setRegName(e.target.value)}
                required
              />
            </FormField>

            <FormField id="reg-email" label="البريد الإلكتروني أو اسم المستخدم">
              <Input
                id="reg-email"
                type="text"
                dir="ltr"
                className="text-end"
                placeholder="owner@liv.com"
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                required
              />
            </FormField>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField id="reg-password" label="كلمة المرور">
                <div className="relative">
                  <Input
                    id="reg-password"
                    type={showRegPassword ? "text" : "password"}
                    dir="ltr"
                    className="pl-11 pr-3 text-right"
                    placeholder="8 أحرف على الأقل"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegPassword((prev) => !prev)}
                    aria-label={showRegPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
                    className="absolute inset-y-0 left-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
                  >
                    {showRegPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </FormField>
              <FormField id="reg-confirm" label="تأكيد كلمة المرور">
                <Input
                  id="reg-confirm"
                  type={showRegPassword ? "text" : "password"}
                  dir="ltr"
                  className="text-end"
                  placeholder="••••••••"
                  value={regConfirm}
                  onChange={(e) => setRegConfirm(e.target.value)}
                  required
                />
              </FormField>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-sm font-medium text-foreground">الصلاحية المطلوبة</label>
                <span className="text-[11px] text-muted-foreground">مالك 1 • مدير حتى 2 • كاشير متعدد</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {ROLES_LIST.map((role) => {
                  const profile = PRESET_PROFILES[role];
                  const Icon = ROLE_ICONS[role];
                  const active = selectedRole === role;
                  const count = getRoleAccountCounts()[role] ?? 0;
                  const limit = ROLE_ACCOUNT_LIMITS[role];
                  const ownerSetupRequired = savedAccounts.length === 0 && role !== "admin";
                  const isFull = ownerSetupRequired || (limit !== null && count >= limit);
                  return (
                    <button
                      key={role}
                      type="button"
                      disabled={isFull}
                      onClick={() => !isFull && setSelectedRole(role)}
                      className={`flex flex-col items-center gap-1 rounded-xl border p-3 text-center transition-all disabled:cursor-not-allowed disabled:opacity-45 ${
                        active && !isFull
                          ? "border-primary bg-primary-soft/60 text-primary ring-1 ring-primary"
                          : "border-border bg-surface hover:bg-surface-subtle text-muted-foreground"
                      }`}
                    >
                      <Icon className="size-4" />
                      <span className="text-xs font-bold">{profile.label}</span>
                      {limit !== null && (
                        <span className="text-[10px] font-semibold num opacity-80">
                          {ownerSetupRequired
                            ? "حساب المالك أولًا"
                            : limit !== null && isFull
                              ? `مكتمل (${count}/${limit})`
                              : `${count}/${limit}`}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <Button type="submit" size="lg" className="w-full mt-2" loading={loading}>
              <UserPlus className="size-4" />
              <span>إنشاء الحساب والدخول</span>
              <ArrowLeft className="size-4" />
            </Button>
          </form>
        </TabsContent>}
      </Tabs>
    </AuthLayout>
  );
}
