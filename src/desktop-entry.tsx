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

import { hydrateFromDesktopDisk, initTauriDesktopBridge, initialDesktopPendingExitState, notifyDesktopPendingExit } from "./lib/desktop-bridge";
import { getStoredMockUser } from "./lib/mock-auth";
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

function DesktopStorageLoadFailure({ message }: { message: string }) {
  return (
    <div
      dir="rtl"
      className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground"
    >
      <section className="w-full max-w-xl rounded-2xl border border-destructive/30 bg-card p-6 shadow-lg">
        <h1 className="text-lg font-black text-destructive">تعذر تحميل بيانات النظام</h1>
        <p className="mt-3 text-sm leading-7">
          لم يتمكن LIV Cashier من قراءة قاعدة البيانات المحلية. أوقفنا فتح النظام حتى لا يعمل
          ببيانات ناقصة أو يستبدل بياناتك الحالية.
        </p>
        <p className="mt-3 rounded-xl bg-muted p-3 text-xs leading-6" dir="ltr">
          {message}
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-5 h-10 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground"
        >
          إعادة المحاولة
        </button>
      </section>
    </div>
  );
}

async function bootstrapDesktop() {
  initAppTheme();

  const rootEl = document.getElementById("root");
  if (!rootEl) return;

  try {
    await initTauriDesktopBridge();
    await hydrateFromDesktopDisk();

    // The auth page does not mount AppShell. Initialise the native close guard
    // before marking the desktop ready so an unauthenticated first-run screen
    // can be closed normally, while an existing signed-in session stays guarded
    // until AppShell finishes loading held-sale state.
    let hasLocalSession = false;
    try {
      hasLocalSession = Boolean(getStoredMockUser());
    } catch {
      // A corrupt/unknown local session is not an active cashier session.
    }
    await notifyDesktopPendingExit(initialDesktopPendingExitState(hasLocalSession));
    await window.livDesktop?.markDesktopReady();
  } catch (error) {
    try {
      await window.livDesktop?.markDesktopLoadFailed();
    } catch {
      // Keep the diagnostic screen visible even if the status update cannot be sent.
    }
    const message = error instanceof Error ? error.message : String(error);
    createRoot(rootEl).render(<DesktopStorageLoadFailure message={message} />);
    return;
  }

  if (!window.location.hash || window.location.hash === "#/" || window.location.hash === "#") {
    window.location.hash = "#/dashboard";
  }

  createRoot(rootEl).render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
}

void bootstrapDesktop();
