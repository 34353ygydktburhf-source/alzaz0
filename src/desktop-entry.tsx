import { QueryClient } from "@tanstack/react-query";
import { RouterProvider, createHashHistory, createRouter } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "@fontsource/cairo/400.css";
import "@fontsource/cairo/600.css";
import "@fontsource/cairo/700.css";
import "@fontsource/cairo/800.css";
import "@fontsource/ibm-plex-sans-arabic/400.css";
import "@fontsource/ibm-plex-sans-arabic/600.css";
import "@fontsource/ibm-plex-sans-arabic/700.css";
import "./styles.css";

import { hydrateFromDesktopDisk, initTauriDesktopBridge, isDesktopApp } from "./lib/desktop-bridge";
import { initAppTheme } from "./lib/theme";
import { routeTree } from "./routeTree.gen";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 0,
      gcTime: 30 * 60 * 1000,
      refetchOnWindowFocus: true,
      refetchOnMount: "always",
      refetchOnReconnect: false,
      retry: 0,
    },
  },
});

function DesktopPendingFallback() {
  return (
    <div className="page-container space-y-4 animate-pulse" aria-busy="true">
      <div className="h-8 w-48 rounded-lg bg-surface-subtle" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="h-24 rounded-2xl bg-surface-subtle" />
        <div className="h-24 rounded-2xl bg-surface-subtle" />
        <div className="h-24 rounded-2xl bg-surface-subtle" />
        <div className="h-24 rounded-2xl bg-surface-subtle" />
      </div>
      <div className="h-64 rounded-2xl bg-surface-subtle" />
    </div>
  );
}

const router = createRouter({
  routeTree,
  context: { queryClient },
  history: createHashHistory(),
  scrollRestoration: true,
  defaultPreload: "intent",
  defaultPreloadDelay: 150,
  defaultPreloadStaleTime: 5 * 60 * 1000,
  defaultPendingMs: 120,
  defaultPendingMinMs: 150,
  defaultPendingComponent: DesktopPendingFallback,
});

async function bootstrapDesktop() {
  initAppTheme();
  initTauriDesktopBridge();
  if (!isDesktopApp()) {
    throw new Error("تعذّر الاتصال بمحرك تخزين Windows المحلي.");
  }
  await hydrateFromDesktopDisk();
  if (!window.location.hash || window.location.hash === "#/" || window.location.hash === "#") {
    window.location.hash = "#/dashboard";
  }
  const rootEl = document.getElementById("root");
  if (rootEl) {
    createRoot(rootEl).render(
      <StrictMode>
        <RouterProvider router={router} />
      </StrictMode>,
    );
  }
}

void bootstrapDesktop().catch((error: unknown) => {
  console.error("LIV Cashier desktop startup failed:", error);
  const rootEl = document.getElementById("root");
  if (!rootEl) return;

  createRoot(rootEl).render(
    <main
      dir="rtl"
      className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground"
    >
      <section className="w-full max-w-xl space-y-4 rounded-2xl border border-destructive/30 bg-card p-6 text-center shadow-sm">
        <h1 className="text-xl font-bold">تعذّر تشغيل قاعدة البيانات المحلية</h1>
        <p className="text-sm leading-7 text-muted-foreground">
          لم يتمكن LIV Cashier من قراءة بيانات الجهاز أو الاتصال بمحرك التخزين. لم نفتح النظام حتى
          لا تعمل على بيانات غير محفوظة. تحقق من صلاحيات مجلد بيانات التطبيق ثم أعد المحاولة.
        </p>
        <button
          type="button"
          className="rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground"
          onClick={() => window.location.reload()}
        >
          إعادة المحاولة
        </button>
      </section>
    </main>,
  );
});
