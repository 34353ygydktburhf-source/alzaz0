import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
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

// AI overlays removed per user request

export function AppShell({ children }: { children: ReactNode }) {
  const { data: staff } = useCurrentStaff();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const roles = useMemo(() => staff?.roles ?? [], [staff?.roles]);
  const handleOpenSearch = useCallback(() => setSearchOpen(true), []);
  const {
    data: heldSales = [],
    isLoading: heldSalesLoading,
    isFetching: heldSalesFetching,
    isError: heldSalesError,
  } = useQuery(heldSalesQuery);

  // Sync pending held invoices to Tauri/Rust window close guard
  useEffect(() => {
    void notifyDesktopPendingExit(
      heldSalesLoading || heldSalesFetching || heldSalesError ? null : heldSales.length,
    ).catch(() => {
      // Rust keeps the close guard in the unknown state if this synchronization fails.
    });
  }, [heldSales.length, heldSalesLoading, heldSalesFetching, heldSalesError]);

  // Block new POS actions while the native close handler is saving the final snapshot.
  useEffect(() => {
    const onPreparing = () => setIsClosing(true);
    const onCancelled = () => setIsClosing(false);
    window.addEventListener("liv:close-preparing", onPreparing);
    window.addEventListener("liv:close-cancelled", onCancelled);
    return () => {
      window.removeEventListener("liv:close-preparing", onPreparing);
      window.removeEventListener("liv:close-cancelled", onCancelled);
    };
  }, []);

  // Desktop mode: create a baseline backup only when none exists; later backups
  // run every 35 minutes only when local data has changed.
  useEffect(() => {
    if (!isDesktopApp()) return;
    if (window.livDesktop) {
      void window.livDesktop
        .listBackups()
        .then((list) => {
          if (list.length === 0) {
            void triggerDesktopBackup("periodic").then((result) => {
              if (!result.ok) {
                toast.error("تعذر إنشاء النسخة الاحتياطية الأولى. راجع مجلد النسخ الاحتياطي.");
              }
            });
          }
        })
        .catch((error) => {
          toast.error(
            error instanceof Error
              ? error.message
              : "تعذر الوصول إلى مجلد النسخ الاحتياطي المحدد.",
          );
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
        void triggerDesktopBackup("periodic").then((result) => {
          if (result.ok) {
            lastBackupSig = currentSig;
          } else {
            toast.error("تعذر إنشاء النسخة الاحتياطية الدورية. راجع مجلد النسخ الاحتياطي.");
          }
        });
      },
      35 * 60 * 1000,
    );
    return () => {
      window.clearInterval(periodic);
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
      if (isClosing) return;
      if (e.key === "F2") {
        e.preventDefault();
        void navigate({ to: "/pos" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate, isClosing]);

  return (
    <>
      <SidebarProvider key={staff?.id ?? "guest"} open={open} onOpenChange={setOpen}>
        <MemoizedSidebar roles={roles} staff={staff} />
        <SidebarInset className="min-w-0 bg-background">
          <MemoizedHeader staff={staff} onOpenSearch={handleOpenSearch} />
          <div className="flex-1">{children}</div>
        </SidebarInset>
        <CommandPalette open={searchOpen} onOpenChange={setSearchOpen} roles={roles} />
        <FloatingCalculator />
      </SidebarProvider>
      {isClosing && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-background/90 p-6 backdrop-blur-sm"
          role="status"
          aria-live="polite"
          aria-busy="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 text-center shadow-xl">
            <div className="mx-auto mb-4 size-8 animate-spin rounded-full border-4 border-primary/20 border-t-primary" />
            <h2 className="text-base font-black text-foreground">جارٍ حفظ بيانات النظام</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              يتم حفظ قاعدة البيانات وإنشاء نسخة احتياطية نهائية. لا تغلق التطبيق أو تفصل الجهاز الآن.
            </p>
          </div>
        </div>
      )}
    </>
  );
}
