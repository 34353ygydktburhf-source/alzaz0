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

import { hydrateFromDesktopDisk, initTauriDesktopBridge } from "./lib/desktop-bridge";
import { initAppTheme } from "./lib/theme";
import { routeTree } from "./routeTree.gen";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      gcTime: 30 * 60 * 1000,
      refetchOnWindowFocus: false,
      refetchOnMount: false,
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

void bootstrapDesktop();
