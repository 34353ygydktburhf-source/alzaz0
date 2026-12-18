import { Link, Outlet, createFileRoute, redirect, useRouterState } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";

import { LivAiProvider } from "@/components/ai/liv-ai-context";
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
      if (staff && !canAccessPath(staff.roles, location.pathname)) {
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
  const { data: staff } = useCurrentStaff();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const allowed = !staff || canAccessPath(staff.roles, pathname);
  const fallback = staff && canAccessPath(staff.roles, "/pos") ? "/pos" : "/dashboard";

  return (
    <LivAiProvider>
      <AppShell>
        {allowed ? (
          <Outlet />
        ) : (
          <div className="page-container flex min-h-[60vh] items-center justify-center">
            <div className="surface-card max-w-md p-6 text-center space-y-3">
              <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-destructive-soft text-destructive">
                <ShieldAlert className="size-6" />
              </span>
              <h1 className="text-title">غير مصرح لك بالوصول</h1>
              <p className="text-caption text-muted-foreground">
                حسابك الحالي لا يملك صلاحية فتح هذه الشاشة. يمكنك العودة إلى نقطة البيع أو لوحة
                التحكم.
              </p>
              <Button asChild>
                <Link to={fallback}>العودة للشاشة المتاحة</Link>
              </Button>
            </div>
          </AppShell>
        )}
      </AppShell>
    </LivAiProvider>
  );
}
