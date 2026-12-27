import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
  CheckCircle2,
  Crown,
  Lock,
  RotateCcw,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  UserCheck,
  Wallet,
  Boxes,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { useCurrentStaff } from "@/hooks/use-current-staff";
import { ROLE_LABELS, type AppRole } from "@/lib/navigation";
import {
  getRolePermissions,
  PERMISSION_DEFINITIONS,
  resetRolePermissions,
  saveRolePermissions,
  type PermissionKey,
  type RolePermissionMap,
} from "@/lib/permissions";
import { pageMeta } from "@/lib/seo";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/roles")({
  head: () => ({
    meta: pageMeta("الأدوار والصلاحيات", "تخصيص وتوزيع الصلاحيات الفعلية للمالك والمدير والكاشير."),
  }),
  component: RolesPage,
});

const SECTION_META: Record<string, { icon: typeof ShoppingCart; tone: string }> = {
  "المبيعات والـ POS": { icon: ShoppingCart, tone: "text-primary bg-primary/10 border-primary/20" },
  "المخزون والمنتجات": { icon: Boxes, tone: "text-amber-600 bg-amber-500/10 border-amber-500/20" },
  "المالية والتقارير": {
    icon: Wallet,
    tone: "text-emerald-600 bg-emerald-500/10 border-emerald-500/20",
  },
  "إدارة النظام": {
    icon: Settings2,
    tone: "text-violet-600 bg-violet-500/10 border-violet-500/20",
  },
};

export function RolesPage({ embedded = false }: { embedded?: boolean }) {
  const { data: staff, isLoading, isError } = useCurrentStaff();
  const qc = useQueryClient();
  const currentRole: AppRole = staff?.roles[0] ?? "cashier";
  const isOwner = Boolean(staff?.roles.includes("admin")) && !isLoading && !isError;

  const [perms, setPerms] = useState<RolePermissionMap>(() => getRolePermissions());
  const [selectedRole, setSelectedRole] = useState<"manager" | "cashier">("manager");

  const togglePerm = (role: "manager" | "cashier", key: PermissionKey, value: boolean) => {
    if (!isOwner) {
      toast.error("تعديل مصفوفة الصلاحيات متاح لمالك النظام فقط");
      return;
    }
    const next: RolePermissionMap = {
      ...perms,
      [role]: {
        ...perms[role],
        [key]: value,
      },
    };
    setPerms(next);
    saveRolePermissions(next);
    void qc.invalidateQueries();
    toast.success("تم تحديث الصلاحية وتطبيقها فوراً");
  };

  const toggleSectionAll = (role: "manager" | "cashier", sectionName: string, enable: boolean) => {
    if (!isOwner) {
      toast.error("تعديل مصفوفة الصلاحيات متاح لمالك النظام فقط");
      return;
    }
    const sectionKeys = PERMISSION_DEFINITIONS.filter((p) => p.section === sectionName).map(
      (p) => p.key,
    );
    const updatedRolePerms = { ...perms[role] };
    for (const k of sectionKeys) updatedRolePerms[k] = enable;

    const next: RolePermissionMap = {
      ...perms,
      [role]: updatedRolePerms,
    };
    setPerms(next);
    saveRolePermissions(next);
    void qc.invalidateQueries();
    toast.success(
      enable ? `تم تفعيل كل صلاحيات "${sectionName}"` : `تم إيقاف كل صلاحيات "${sectionName}"`,
    );
  };

  const handleResetDefaults = () => {
    if (!isOwner) return;
    const def = resetRolePermissions();
    setPerms(def);
    void qc.invalidateQueries();
    toast.success("تمت استعادة الصلاحيات الافتراضية بنجاح");
  };

  const managerCount = PERMISSION_DEFINITIONS.filter((p) => perms.manager[p.key]).length;
  const cashierCount = PERMISSION_DEFINITIONS.filter((p) => perms.cashier[p.key]).length;
  const totalCount = PERMISSION_DEFINITIONS.length;
  const sections = Array.from(new Set(PERMISSION_DEFINITIONS.map((p) => p.section)));

  if (isLoading) {
    return (
      <div className={cn(embedded ? "space-y-6" : "page-container space-y-6")}>
        <Card className="p-6 text-center text-sm text-muted-foreground">جارٍ التحقق من صلاحيات الحساب...</Card>
      </div>
    );
  }

  if (isError || !staff || staff.roles.length === 0) {
    return (
      <div className={cn(embedded ? "space-y-6" : "page-container space-y-6")}>
        <Card className="p-6 text-center space-y-2">
          <ShieldAlert className="mx-auto size-7 text-warning" />
          <h2 className="font-bold">تعذر التحقق من صلاحيات الحساب</h2>
          <p className="text-sm text-muted-foreground">لن يتم عرض إعدادات الأدوار أو السماح بتعديلها حتى يتم التحقق من حساب مسجل.</p>
        </Card>
      </div>
    );
  }

  return (
    <div className={cn(embedded ? "space-y-6" : "page-container space-y-6")}>
      {!embedded && (
        <PageHeader
          title="الأدوار والصلاحيات"
          description="تصميم تفاعلي مرن للتحكم في صلاحيات كل دور وظيفي في المتجر وتطبيقها فوراً."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {isOwner && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleResetDefaults}
                  className="gap-1.5 font-bold"
                >
                  <RotateCcw className="size-3.5" />
                  <span>استعادة الافتراضي</span>
                </Button>
              )}
              <Badge
                variant="outline"
                className="h-9 gap-2 px-3 text-xs border-primary/20 bg-primary-soft text-primary font-bold"
              >
                <Sparkles className="size-3.5" />
                <span>دورك الحالي: {ROLE_LABELS[currentRole]}</span>
              </Badge>
            </div>
          }
        />
      )}

      {!isOwner && (
        <Card className="p-4 border-warning/40 bg-warning/5">
          <div className="flex items-center gap-2 text-sm font-bold text-foreground">
            <ShieldAlert className="size-5 text-warning shrink-0" />
            <span>
              أنت تشاهد الصلاحيات بصلاحية {ROLE_LABELS[currentRole]}. تعديل الصلاحيات مخصص لمالك
              المتجر فقط.
            </span>
          </div>
        </Card>
      )}

      {/* Role Cards with Progress Bars */}
      <div className="grid gap-4 md:grid-cols-3">
        {/* Owner Card */}
        <Card
          className={cn(
            "relative overflow-hidden border-2 transition-all",
            currentRole === "admin" ? "border-amber-500 shadow-md" : "border-border",
          )}
        >
          <CardHeader className="pb-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex size-10 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600">
                  <Crown className="size-5" />
                </span>
                <div>
                  <CardTitle className="text-base font-bold">المالك (Owner)</CardTitle>
                  <CardDescription className="text-xs">كامل الصلاحيات بدون قيود</CardDescription>
                </div>
              </div>
              <Badge className="bg-amber-500/15 text-amber-700 border-amber-500/30 hover:bg-amber-500/20 font-bold gap-1">
                <Lock className="size-3" />
                <span className="num">
                  {totalCount}/{totalCount}
                </span>
              </Badge>
            </div>
            <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full w-full rounded-full bg-amber-500" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-center text-xs font-bold text-muted-foreground py-1.5">
              {currentRole === "admin" ? "الحساب النشط حالياً" : "صلاحيات كاملة للنظام"}
            </div>
          </CardContent>
        </Card>

        {/* Manager Card */}
        <Card
          onClick={() => setSelectedRole("manager")}
          className={cn(
            "relative cursor-pointer overflow-hidden border-2 transition-all hover:shadow-sm",
            selectedRole === "manager"
              ? "border-primary ring-2 ring-primary/15 shadow-md"
              : "border-border",
          )}
        >
          <CardHeader className="pb-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex size-10 items-center justify-center rounded-xl bg-primary/15 text-primary">
                  <UserCheck className="size-5" />
                </span>
                <div>
                  <CardTitle className="text-base font-bold">المشرف (Manager)</CardTitle>
                  <CardDescription className="text-xs">
                    إدارة التشغيل والمخزون والتقارير
                  </CardDescription>
                </div>
              </div>
              <Badge variant="secondary" className="num font-bold">
                {managerCount}/{totalCount}
              </Badge>
            </div>
            <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-all duration-300"
                style={{ width: `${Math.round((managerCount / totalCount) * 100)}%` }}
              />
            </div>
          </CardHeader>
          <CardContent className="flex gap-2">
            <Button
              size="sm"
              variant={selectedRole === "manager" ? "default" : "outline"}
              onClick={(e) => {
                e.stopPropagation();
                setSelectedRole("manager");
              }}
              className="flex-1 text-xs font-bold"
            >
              تعديل الصلاحيات
            </Button>
          </CardContent>
        </Card>

        {/* Cashier Card */}
        <Card
          onClick={() => setSelectedRole("cashier")}
          className={cn(
            "relative cursor-pointer overflow-hidden border-2 transition-all hover:shadow-sm",
            selectedRole === "cashier"
              ? "border-emerald-600 ring-2 ring-emerald-500/15 shadow-md"
              : "border-border",
          )}
        >
          <CardHeader className="pb-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex size-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600">
                  <ShoppingCart className="size-5" />
                </span>
                <div>
                  <CardTitle className="text-base font-bold">الكاشير (Cashier)</CardTitle>
                  <CardDescription className="text-xs">
                    البيع السريع والورديات والمرتجعات
                  </CardDescription>
                </div>
              </div>
              <Badge variant="secondary" className="num font-bold">
                {cashierCount}/{totalCount}
              </Badge>
            </div>
            <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                style={{ width: `${Math.round((cashierCount / totalCount) * 100)}%` }}
              />
            </div>
          </CardHeader>
          <CardContent className="flex gap-2">
            <Button
              size="sm"
              variant={selectedRole === "cashier" ? "default" : "outline"}
              onClick={(e) => {
                e.stopPropagation();
                setSelectedRole("cashier");
              }}
              className="flex-1 text-xs font-bold"
            >
              تعديل الصلاحيات
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* Role Permissions Editor — Grouped Cards */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="size-5 text-primary" />
            <div>
              <h2 className="text-sm font-extrabold text-foreground">
                تخصيص صلاحيات:{" "}
                {selectedRole === "manager" ? "المشرف (Manager)" : "الكاشير (Cashier)"}
              </h2>
              <p className="text-xs text-muted-foreground">
                يمكنك تفعيل أو إيقاف أي صلاحية بشكل فردي أو للمجموعة كاملة.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 rounded-lg bg-muted p-1">
            <button
              type="button"
              onClick={() => setSelectedRole("manager")}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-bold transition-all",
                selectedRole === "manager"
                  ? "bg-background text-primary shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              المشرف ({managerCount})
            </button>
            <button
              type="button"
              onClick={() => setSelectedRole("cashier")}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-bold transition-all",
                selectedRole === "cashier"
                  ? "bg-background text-emerald-600 shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              الكاشير ({cashierCount})
            </button>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          {sections.map((sectionName) => {
            const sectionPerms = PERMISSION_DEFINITIONS.filter((p) => p.section === sectionName);
            const activeInSection = sectionPerms.filter((p) => perms[selectedRole][p.key]).length;
            const allEnabled = activeInSection === sectionPerms.length;
            const meta = SECTION_META[sectionName] ?? {
              icon: ShieldCheck,
              tone: "text-primary bg-primary/10 border-primary/20",
            };
            const SectionIcon = meta.icon;

            return (
              <Card key={sectionName} className="overflow-hidden border-border">
                <CardHeader className="border-b border-border/60 bg-surface-subtle/40 py-3.5 px-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={cn(
                          "flex size-8 items-center justify-center rounded-lg border",
                          meta.tone,
                        )}
                      >
                        <SectionIcon className="size-4" />
                      </span>
                      <div>
                        <CardTitle className="text-sm font-extrabold">{sectionName}</CardTitle>
                        <p className="text-[11px] text-muted-foreground num">
                          مفعّل {activeInSection} من {sectionPerms.length}
                        </p>
                      </div>
                    </div>
                    {isOwner && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => toggleSectionAll(selectedRole, sectionName, !allEnabled)}
                        className="h-7 px-2.5 text-[11px] font-bold"
                      >
                        {allEnabled ? "إيقاف الكل" : "تفعيل الكل"}
                      </Button>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="divide-y divide-border/50 p-0">
                  {sectionPerms.map((p) => {
                    const checked = perms[selectedRole][p.key];
                    return (
                      <div
                        key={p.key}
                        className={cn(
                          "flex items-center justify-between gap-4 px-4 py-3.5 transition-colors",
                          checked ? "bg-primary-soft/10" : "hover:bg-surface-subtle/50",
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs sm:text-sm font-bold text-foreground">
                              {p.name}
                            </span>
                            {checked && <CheckCircle2 className="size-3.5 text-primary shrink-0" />}
                          </div>
                          <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                            {p.description}
                          </p>
                        </div>
                        <div className="shrink-0">
                          <Switch
                            checked={checked}
                            disabled={!isOwner}
                            onCheckedChange={(v) => togglePerm(selectedRole, p.key, v)}
                            aria-label={`${p.name} لـ ${selectedRole === "manager" ? "المشرف" : "الكاشير"}`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    </div>
  );
}
