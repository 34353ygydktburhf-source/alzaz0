import { Link, Outlet, createFileRoute, redirect, useRouterState } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";

import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { getMockCurrentStaff, useCurrentStaff } from "@/hooks/use-current-staff";
import { supabase } from "@/integrations/supabase/client";
import { isDesktopApp } from "@/lib/desktop-bridge";
import { getStoredMockUser } from "@/lib/mock-auth";
import { canAccessPath } from "@/lib/navigation";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const mockUser = getStoredMockUser();
    if (mockUser) {
      const staff = getMockCurrentStaff();
      if (!staff || staff.roles.length === 0) {
        throw redirect({ to: "/auth", search: { redirect: location.href } });
      }
      if (!canAccessPath(staff.roles, location.pathname)) {
        const fallback = canAccessPath(staff.roles, "/pos") ? "/pos" : "/dashboard";
        throw redirect({ to: fallback });
      }
      return;
    }

    if (isDesktopApp()) {
      throw redirect({ to: "/auth", search: { redirect: location.href } });
    }

    try {
      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        throw redirect({ to: "/auth", search: { redirect: location.href } });
      }
    } catch (err) {
      if (err && typeof err === "object" && "to" in err) throw err;
      throw redirect({ to: "/auth", search: { redirect: location.href } });
    }
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const { data: staff, isLoading, isError } = useCurrentStaff();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const allowed = !isLoading && !isError && staff !== null && staff !== undefined && staff.roles.length > 0 && canAccessPath(staff.roles, pathname);
  const fallback = staff && canAccessPath(staff.roles, "/pos") ? "/pos" : "/auth";

  return (
    <AppShell>
      {isLoading ? (
        <div className="page-container flex min-h-[60vh] items-center justify-center">
          <div role="status" className="surface-card p-6 text-sm text-muted-foreground">جارٍ التحقق من الحساب والصلاحيات...</div>
        </div>
      ) : allowed ? (
        <Outlet />
      ) : (
        <div className="page-container flex min-h-[60vh] items-center justify-center">
          <div className="surface-card max-w-md p-6 text-center space-y-3">
            <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-destructive-soft text-destructive">
              <ShieldAlert className="size-6" />
            </span>
            <h1 className="text-title">{isError || !staff ? "تعذر التحقق من الحساب" : "غير مصرح لك بالوصول"}</h1>
            <p className="text-caption text-muted-foreground">
              {isError || !staff
                ? "لم يتم تحميل هوية موظف موثوقة؛ تم إيقاف عرض صفحات النظام حفاظًا على الصلاحيات."
                : "حسابك الحالي لا يملك صلاحية فتح هذه الشاشة."}
            </p>
            <Button asChild>
              <Link to={fallback}>العودة إلى شاشة الدخول أو الشاشة المتاحة</Link>
            </Button>
          </div>
        </div>
      )}
    </AppShell>
  );
}
