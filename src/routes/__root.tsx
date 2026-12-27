import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { Toaster } from "@/components/ui/sonner";
import { currentStaffQuery, getMockCurrentStaff } from "@/hooks/use-current-staff";
import { supabase } from "@/integrations/supabase/client";
import { initialDesktopPendingExitState, isDesktopApp, notifyDesktopPendingExit } from "@/lib/desktop-bridge";
import { shouldUseSupabase } from "@/lib/runtime-mode";
import { getStoredMockUser, subscribeMockAuth } from "@/lib/mock-auth";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <p className="num text-7xl font-extrabold text-primary">404</p>
        <h1 className="mt-4 text-title">الصفحة غير موجودة</h1>
        <p className="mt-2 text-body text-muted-foreground">
          ربما تم نقل هذه الصفحة أو أن الرابط غير صحيح.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex h-10 items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover"
          >
            العودة للرئيسية
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  const detailText =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : typeof error === "string"
        ? error
        : "Unexpected error";

  const handleCopyError = () => {
    const payload = [
      `Time: ${new Date().toISOString()}`,
      `Route: ${window.location.hash || window.location.pathname}`,
      `Error: ${detailText}`,
      error instanceof Error && error.stack ? `Stack: ${error.stack}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    void navigator.clipboard?.writeText(payload);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-title">تعذر تحميل هذه الصفحة</h1>
        <p className="mt-2 text-body text-muted-foreground">
          حدث خطأ غير متوقع. يمكنك إعادة المحاولة أو العودة للرئيسية.
        </p>
        <div
          dir="ltr"
          className="mt-4 max-h-24 overflow-auto rounded-lg border border-border bg-surface-subtle px-3 py-2 text-left font-mono text-xs text-muted-foreground"
        >
          {detailText}
        </div>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex h-10 items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover"
          >
            إعادة المحاولة
          </button>
          <button
            type="button"
            onClick={handleCopyError}
            className="inline-flex h-10 items-center justify-center rounded-lg border border-border bg-surface px-4 text-sm font-semibold text-foreground transition-colors hover:bg-surface-subtle"
          >
            نسخ تفاصيل الخطأ
          </button>
          <Link
            to="/"
            className="inline-flex h-10 items-center justify-center rounded-lg border border-border bg-surface px-4 text-sm font-semibold text-foreground transition-colors hover:bg-surface-subtle"
          >
            العودة للرئيسية
          </Link>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "theme-color", content: "#2563EB" },
      { title: "LIV Cashier" },
      { name: "description", content: "LIV Cashier — نظام إدارة المتجر ونقطة البيع." },
      { name: "author", content: "LIV Cashier" },
      { property: "og:title", content: "LIV Cashier" },
      { property: "og:description", content: "LIV Cashier — نظام إدارة المتجر ونقطة البيع." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800&family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap",
      },
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
      { rel: "apple-touch-icon", href: "/livcashier-icon.png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  // In Tauri/desktop SPA mode, desktop.html already provides <html>/<head>/<body>.
  if (isDesktopApp()) {
    return <>{children}</>;
  }
  return (
    <html lang="ar" dir="rtl">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();

  useEffect(() => {
    const syncDesktopCloseGuard = () => {
      if (!isDesktopApp()) return;
      let hasLocalSession = false;
      try {
        hasLocalSession = Boolean(getStoredMockUser());
      } catch {
        // No verified session means no active POS session can be closed from this screen.
      }
      void notifyDesktopPendingExit(initialDesktopPendingExitState(hasLocalSession)).catch(() => {
        // The native guard remains fail-closed if the state update cannot be delivered.
      });
    };

    // This runs on every route, including /auth where AppShell is not mounted.
    syncDesktopCloseGuard();

    let unsubscribeSupabase: (() => void) | undefined;
    if (shouldUseSupabase()) {
      try {
        const { data } = supabase.auth.onAuthStateChange((event) => {
          if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
          void router.invalidate();
          if (event !== "SIGNED_OUT") void queryClient.invalidateQueries();
        });
        unsubscribeSupabase = () => data.subscription.unsubscribe();
      } catch {
        // Offline / local desktop mode without Supabase env vars.
      }
    }
    const unsubscribeMock = subscribeMockAuth(() => {
      syncDesktopCloseGuard();
      const nextStaff = getMockCurrentStaff();
      queryClient.setQueryData(currentStaffQuery.queryKey, nextStaff);
      void queryClient.invalidateQueries({ queryKey: ["pos-shift"] });
      void router.invalidate();
    });
    return () => {
      unsubscribeSupabase?.();
      unsubscribeMock();
    };
  }, [router, queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <Outlet />
      <Toaster />
    </QueryClientProvider>
  );
}
