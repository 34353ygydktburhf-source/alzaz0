import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  type ReactNode,
  Suspense,
  lazy,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import { LivAiProvider, useLivAi } from "@/components/ai/liv-ai-context";
import { FloatingCalculator } from "@/components/app/floating-calculator";
import { AppHeader } from "@/components/layout/app-header";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { CommandPalette } from "@/components/layout/command-palette";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { useCurrentStaff } from "@/hooks/use-current-staff";
import { categoriesQuery, productsQuery } from "@/lib/catalog";
import {
  isDesktopApp,
  notifyDesktopPendingExit,
  syncSnapshotToDesktopDiskSync,
  collectLocalStoreSnapshot,
  triggerDesktopBackup,
} from "@/lib/desktop-bridge";
import { heldSalesQuery, openShiftQuery, storeSettingsQuery } from "@/lib/pos-data";
import {
  customerSummariesQuery,
  defaultInvoiceRange,
  invoicesQuery,
  recentReturnsQuery,
  supplierSummariesQuery,
} from "@/lib/sales-data";

const TABLET_MAX = 1280;

const MemoizedSidebar = memo(AppSidebar);
const MemoizedHeader = memo(AppHeader);

const LivAiDrawer = lazy(() =>
  import("@/components/ai/liv-ai-drawer").then((m) => ({ default: m.LivAiDrawer })),
);
const LivAiLens = lazy(() =>
  import("@/components/ai/liv-ai-lens").then((m) => ({ default: m.LivAiLens })),
);
const LivAiGuide = lazy(() =>
  import("@/components/ai/liv-ai-guide").then((m) => ({ default: m.LivAiGuide })),
);

function AiOverlays() {
  const { lensActive, guideActive } = useLivAi();
  return (
    <Suspense fallback={null}>
      <LivAiDrawer />
      {lensActive && <LivAiLens />}
      {guideActive && <LivAiGuide />}
    </Suspense>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { data: staff } = useCurrentStaff();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const roles = useMemo(() => staff?.roles ?? [], [staff?.roles]);
  const handleOpenSearch = useCallback(() => setSearchOpen(true), []);
  const { data: heldSales = [] } = useQuery(heldSalesQuery);

  // Sync pending held invoices to Tauri/Rust window close guard
  useEffect(() => {
    notifyDesktopPendingExit(heldSales.length);
  }, [heldSales.length]);

  // Desktop mode: ensure a backup exists at least every 3 days, plus periodic 30 min backups
  useEffect(() => {
    if (!isDesktopApp()) return;
    if (window.livDesktop) {
      void window.livDesktop
        .listBackups()
        .then((list) => {
          const latest = list[0];
          const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
          if (!latest || Date.now() - new Date(latest.createdAt).getTime() >= threeDaysMs) {
            void triggerDesktopBackup("periodic");
          }
        })
        .catch(() => {
          // ignore
        });
    }
    const getSnapshotSig = () => {
      try {
        return JSON.stringify(collectLocalStoreSnapshot());
      } catch {
        return "";
      }
    };
    let lastBackupSig = getSnapshotSig();
    const periodic = window.setInterval(
      () => {
        const currentSig = getSnapshotSig();
        if (!currentSig || currentSig === lastBackupSig) return;
        lastBackupSig = currentSig;
        void triggerDesktopBackup("periodic");
      },
      30 * 60 * 1000,
    );
    const onUnload = () => {
      syncSnapshotToDesktopDiskSync();
    };
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.clearInterval(periodic);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, []);

  // Pre-warm core queries in priority tiers during browser idle time
  useEffect(() => {
    const scheduleIdle = (cb: () => void, delayMs: number): (() => void) => {
      const win = window as Window & {
        requestIdleCallback?: (fn: () => void, opts?: { timeout: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      };
      if (typeof win.requestIdleCallback === "function") {
        const id = win.requestIdleCallback(cb, { timeout: delayMs });
        return () => win.cancelIdleCallback?.(id);
      }
      const timer = window.setTimeout(cb, delayMs);
      return () => window.clearTimeout(timer);
    };

    let cancelTier2: (() => void) | undefined;
    const cancelTier1 = scheduleIdle(() => {
      void qc.prefetchQuery(productsQuery);
      void qc.prefetchQuery(categoriesQuery);
      void qc.prefetchQuery(openShiftQuery);
      void qc.prefetchQuery(storeSettingsQuery);

      cancelTier2 = scheduleIdle(() => {
        void qc.prefetchQuery(customerSummariesQuery);
        void qc.prefetchQuery(supplierSummariesQuery);
        void qc.prefetchQuery(invoicesQuery(defaultInvoiceRange()));
        void qc.prefetchQuery(recentReturnsQuery);
      }, 1500);
    }, 800);

    return () => {
      cancelTier1();
      cancelTier2?.();
    };
  }, [qc]);

  // Tablets and small laptops start with the icon-only menu to keep room for content.
  useEffect(() => {
    if (window.innerWidth < TABLET_MAX) setOpen(false);
  }, []);

  // Global POS shortcut.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        void navigate({ to: "/pos" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  return (
    <LivAiProvider>
      <SidebarProvider key={staff?.id ?? "guest"} open={open} onOpenChange={setOpen}>
        <MemoizedSidebar roles={roles} staff={staff} />
        <SidebarInset className="min-w-0 bg-background">
          <MemoizedHeader staff={staff} onOpenSearch={handleOpenSearch} />
          <div className="flex-1">{children}</div>
        </SidebarInset>
        <CommandPalette open={searchOpen} onOpenChange={setSearchOpen} roles={roles} />
        <FloatingCalculator />
        <AiOverlays />
      </SidebarProvider>
    </LivAiProvider>
  );
}
