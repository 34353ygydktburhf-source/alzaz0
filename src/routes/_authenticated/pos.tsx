import { shortUnit } from "@/lib/format";
import { hasRolePermission } from "@/lib/permissions";
import { syncSnapshotToDesktopDisk } from "@/lib/desktop-bridge";
import { QuickOperationsDialog, type QuickOperationTab } from "@/components/pos/quick-operations-dialog";
import { allocateFromBatchesLIFO, getProductBatchesLIFO } from "@/lib/stock-batches";
import { getStoredMockUser } from "@/lib/mock-auth";
import { getMockReturns } from "@/lib/mock-data";
import { getMockExpenses } from "@/lib/mock-data";
import { getMockCustomerPayments, getMockSupplierPayments } from "@/lib/mock-data";
import { formatMoney } from "@/lib/format";
import {
  MachineTransactionDialog,
  QuickTreasuryEntryDialog,
  TreasuryHistoryDialog,
  WalletTransferDialog,
} from "@/components/pos/treasury-dialogs";
import { computeShiftTreasurySummary } from "@/lib/treasury";
import { getStoredCategoryIcon } from "@/lib/product-icons";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link, createFileRoute, useRouter } from "@tanstack/react-router";
import {
  BadgePercent,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  Copy,
  CreditCard,
  Layers,
  LockKeyhole,
  Minus,
  Package,
  PackageSearch,
  PauseCircle,
  Plus,
  PlusCircle,
  Printer,
  RotateCcw,
  Scale,
  Banknote,
  History,
  Wallet,
  Smartphone,
  Landmark,
  ArrowRight,
  Pin,
  ShoppingCart,
  Sparkles,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { EmptyState } from "@/components/app/empty-state";
import { Field } from "@/components/app/field";
import { Money } from "@/components/app/money";
import { MetricInfo } from "@/components/app/metric-info";
import { PageHeader } from "@/components/app/page-header";
import { ADD_TO_POS_CART_EVENT } from "@/components/layout/command-palette";
import { CashDrawerDialog } from "@/components/pos/cash-drawer-dialog";
import {
  CheckoutDialog,
  CloseShiftDialog,
  DiscountDialog,
  HeldSalesDialog,
  HoldSaleDialog,
  QuickItemDialog,
} from "@/components/pos/dialogs";
import { PrintableReceipt, Receipt, type ReceiptData } from "@/components/pos/receipt";
import { StockResolutionDialog } from "@/components/pos/stock-resolution-dialog";
import { WeightScaleDialog } from "@/components/pos/weight-scale-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useSidebar } from "@/components/ui/sidebar";
import { currentStaffQuery } from "@/hooks/use-current-staff";
import { categoriesQuery, errorMessage, productsQuery, type Product } from "@/lib/catalog";
import { formatDateTime, formatNumber } from "@/lib/format";
import {
  addToCart,
  applyBatchAllocationsToCart,
  cartCount,
  cartSubtotal,
  discountAmount,
  findByBarcode,
  isWeightUnit,
  lineTotal,
  PAYMENT_LABELS,
  reconcileCart,
  round2,
  setLineQuantity,
  type CartLine,
  type DiscountInput,
} from "@/lib/pos";
import {
  formatInvoiceShareText,
  shareInvoiceExternal,
  shareInvoiceViaWhatsApp,
} from "@/lib/invoice-share";
import {
  completeSale,
  customersQuery,
  heldSalesQuery,
  holdSale,
  openShift,
  openShiftQuery,
  shiftSalesQuery,
  storeSettingsQuery,
  type Shift,
} from "@/lib/pos-data";
import {
  deductDisplayStockAfterSale,
  getProductStockSplit,
  STOCK_LOCATIONS_EVENT,
  validateCartStockLocations,
} from "@/lib/stock-locations";
import { getEffectiveProductPrice, recordProductDiscountSale } from "@/lib/product-discounts";
import { resolveProductIcon } from "@/lib/product-icons";
import { pageMeta } from "@/lib/seo";
import { getStoreProfileSettings } from "@/lib/store-profile";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/pos")({
  head: () => ({
    meta: pageMeta("نقطة البيع", "شاشة البيع السريع للكاشير مع البحث والباركود وسلة المشتريات."),
  }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(productsQuery),
      context.queryClient.ensureQueryData(categoriesQuery),
      context.queryClient.ensureQueryData(currentStaffQuery),
      context.queryClient.ensureQueryData(openShiftQuery),
      context.queryClient.ensureQueryData(storeSettingsQuery),
      context.queryClient.ensureQueryData(customersQuery),
    ]),
  component: PosPage,
  errorComponent: ({ error }) => <ErrorBox error={error} />,
});

function ErrorBox({ error }: { error: unknown }) {
  const router = useRouter();
  return (
    <div role="alert" className="p-6">
      <p className="mb-3 text-destructive">{errorMessage(error)}</p>
      <Button variant="secondary" onClick={() => router.invalidate()}>
        إعادة المحاولة
      </Button>
    </div>
  );
}

const qty = (n: number) => formatNumber(n, Number.isInteger(n) ? 0 : 2);

function PosPage() {
  const { data: shift } = useSuspenseQuery(openShiftQuery);
  return shift ? <Register shift={shift} /> : <OpenShift />;
}

/* ---------------------------------------------------------------- Open shift */

const QUICK_OPENING_AMOUNTS = [0, 50, 100, 200, 500, 1000];

function OpenShift() {
  const qc = useQueryClient();
  const [cash, setCash] = useState("");
  const [wallet, setWallet] = useState("");
  const [machine, setMachine] = useState("");
  const [error, setError] = useState<string | null>(null);

  const open = useMutation({
    mutationFn: () => {
      const val = Number(cash) || 0;
      const walletVal = Number(wallet) || 0;
      const machineVal = Number(machine) || 0;
      return openShift(val, walletVal, machineVal);
    },
    onSuccess: () => {
      toast.success("تم فتح الوردية بنجاح");
      void qc.invalidateQueries({ queryKey: ["pos-shift"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (cash.trim() === "") {
      setError("يرجى كتابة رصيد بداية الوردية (العهدة النقدية في الدرج) قبل المتابعة");
      return;
    }
    const val = Number(cash);
    if (isNaN(val) || val < 0) {
      setError("يرجى إدخال مبلغ صحيح (0 أو أكبر)");
      return;
    }
    setError(null);
    open.mutate();
  };

  return (
    <div className="page-container">
      <PageHeader title="نقطة البيع" description="افتح وردية للبدء في البيع وتسجيل الفواتير." />
      <Card className="mx-auto max-w-md p-6">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex size-12 items-center justify-center rounded-xl bg-primary-soft text-primary">
            <LockKeyhole className="size-6" aria-hidden />
          </span>
          <div>
            <h2 className="text-heading">فتح وردية جديدة</h2>
            <p className="text-caption text-muted-foreground">
              أدخل النقدية الافتتاحية الموجودة في الدرج.
            </p>
          </div>
        </div>
        <form className="grid gap-4" onSubmit={handleSubmit}>
          <Field label="1. رصيد الدرج النقدي (كاش)" required>
            <Input
              type="number"
              min="0"
              step="0.01"
              inputSize="lg"
              placeholder="0.00"
              value={cash}
              onChange={(e) => {
                setCash(e.target.value);
                if (error) setError(null);
              }}
              autoFocus
              required
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="2. رصيد المحفظة الإلكترونية">
              <Input
                type="number"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={wallet}
                onChange={(e) => setWallet(e.target.value)}
              />
            </Field>
            <Field label="3. رصيد المكنة (فوري / أمان)">
              <Input
                type="number"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={machine}
                onChange={(e) => setMachine(e.target.value)}
              />
            </Field>
          </div>

          {/* Quick amount suggestion chips */}
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground font-medium block">مبالغ سريعة:</span>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_OPENING_AMOUNTS.map((amt) => (
                <button
                  type="button"
                  key={amt}
                  onClick={() => {
                    setCash(String(amt));
                    setError(null);
                  }}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                    cash === String(amt)
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-surface-subtle hover:bg-surface text-foreground"
                  }`}
                >
                  {amt === 0 ? "0 (بدون عهدة)" : `${amt} ج.م`}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-destructive/20 bg-destructive-soft px-3 py-2 text-xs font-medium text-destructive"
            >
              {error}
            </p>
          )}

          <Button type="submit" size="lg" block loading={open.isPending}>
            فتح الوردية
          </Button>
        </form>
      </Card>
    </div>
  );
}

/* ---------------------------------------------------------------- Register */

function Register({ shift }: { shift: Shift }) {
  const qc = useQueryClient();
  const { data: products } = useSuspenseQuery(productsQuery);
  const productIconMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof resolveProductIcon>>();
    for (const p of products) {
      map.set(p.id, resolveProductIcon(p.name, p.id));
    }
    return map;
  }, [products]);
  const { data: categories } = useSuspenseQuery(categoriesQuery);
  const { data: staff } = useSuspenseQuery(currentStaffQuery);
  const { data: settings } = useSuspenseQuery(storeSettingsQuery);
  const { data: customers } = useSuspenseQuery(customersQuery);
  const { data: sales = [] } = useQuery(shiftSalesQuery(shift.id));
  const { data: heldSales = [] } = useQuery(heldSalesQuery);
  const roles = staff?.roles ?? [];
  const canManageExpenses = hasRolePermission(roles, "manage_expenses");
  const cartKey = `liv-pos-cart:${staff?.id ?? "anon"}`;

  const { state: sidebarState, toggleSidebar } = useSidebar();
  const isSidebarCollapsed = sidebarState === "collapsed";

  const [shiftBarExpanded, setShiftBarExpanded] = useState(false);
  const [treasuryDialog, setTreasuryDialog] = useState<null | "wallet" | "machine" | "entry">(null);
  const [quickOpsTab, setQuickOpsTab] = useState<QuickOperationTab | null>(null);
  const [treasuryVersion, setTreasuryVersion] = useState(0);
  const [treasuryHistoryOpen, setTreasuryHistoryOpen] = useState(false);
  const [pinnedCats, setPinnedCats] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem("liv:pinned-categories-v1");
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [catUsage, setCatUsage] = useState<Record<string, number>>(() => {
    if (typeof window === "undefined") return {};
    try {
      const raw = localStorage.getItem("liv:category-usage-v1");
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  });
  const togglePinCategory = (catId: string) => {
    setPinnedCats((prev) => {
      const exists = prev.includes(catId);
      const next = exists ? prev.filter((id) => id !== catId) : [catId, ...prev];
      try {
        localStorage.setItem("liv:pinned-categories-v1", JSON.stringify(next));
        void syncSnapshotToDesktopDisk();
      } catch {
        // ignore
      }
      return next;
    });
  };
  const openCategoryWithTrack = (catId: string) => {
    setCatUsage((prev) => {
      const next = { ...prev, [catId]: (prev[catId] ?? 0) + 1 };
      try {
        localStorage.setItem("liv:category-usage-v1", JSON.stringify(next));
        void syncSnapshotToDesktopDisk();
      } catch {
        // ignore
      }
      return next;
    });
    setCategory(catId);
  };
  const [drawerDetailsOpen, setDrawerDetailsOpen] = useState(false);
  const [category, setCategory] = useState("all");
  const [lines, setLines] = useState<CartLine[]>([]);
  const [discount, setDiscount] = useState<DiscountInput | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [dialog, setDialog] = useState<
    | null
    | "checkout"
    | "discount"
    | "close"
    | "clear"
    | "hold"
    | "held"
    | "quick-item"
    | "stock-resolution"
  >(null);
  const [, setStockTick] = useState(0);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [scaleProduct, setScaleProduct] = useState<Product | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);

  const playScanBeep = () => {
    try {
      if (getStoreProfileSettings().barcodeSound === false) return;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") void ctx.resume();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 1100;
      gain.gain.value = 0.08;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.08);
    } catch {
      // ignore audio context restrictions
    }
  };

  const effectiveProducts = useMemo(
    () =>
      products.map((p) => {
        const eff = getEffectiveProductPrice(p);
        return eff.hasDiscount
          ? { ...p, price: eff.effectivePrice, originalPrice: eff.originalPrice }
          : { ...p, originalPrice: undefined };
      }),
    [products],
  );

  useEffect(() => {
    const onStockUpdate = () => setStockTick((t) => t + 1);
    window.addEventListener(STOCK_LOCATIONS_EVENT, onStockUpdate);
    return () => window.removeEventListener(STOCK_LOCATIONS_EVENT, onStockUpdate);
  }, []);

  useEffect(() => {
    if (!heldSales.length) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [heldSales.length]);

  // Saved cart survives refreshes and accidental navigation.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(cartKey);
      if (raw) {
        const saved = JSON.parse(raw) as { lines?: CartLine[]; discount?: DiscountInput | null };
        setLines(reconcileCart(saved.lines ?? [], effectiveProducts, { allowBackorder: true }));
        setDiscount(saved.discount ?? null);
      }
    } catch {
      /* ignore a corrupt saved cart */
    }
    setHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartKey]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(cartKey, JSON.stringify({ lines, discount }));
    } catch {
      // ignore storage quota errors
    }
  }, [hydrated, cartKey, lines, discount]);

  // Keep prices and stock current after edits or sales.
  useEffect(() => {
    if (hydrated) setLines((l) => reconcileCart(l, effectiveProducts, { allowBackorder: true }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveProducts]);

  const categoryMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categories) {
      map.set(c.id, c.name);
    }
    return map;
  }, [categories]);

  const activeProducts = useMemo(() => products.filter((p) => p.is_active), [products]);
  const hasManyProducts = activeProducts.length > 15;

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: activeProducts.length };
    for (const p of activeProducts) {
      if (p.category_id) {
        counts[p.category_id] = (counts[p.category_id] || 0) + 1;
      }
    }
    return counts;
  }, [activeProducts]);

  const subtotal = cartSubtotal(lines);
  const discountValue = discountAmount(subtotal, discount);
  const total = round2(subtotal - discountValue);
  const shiftTotal = round2(sales.reduce((a, s) => a + s.total, 0));
  const displayedProducts = useMemo(() => {
    if (hasManyProducts && category === "all") {
      // Show top-selling suggestions instead of an empty screen
      return [...activeProducts]
        .filter((p) => p.stock > 0)
        .sort((a, b) => b.price - b.cost - (a.price - a.cost))
        .slice(0, 8);
    }
    const base =
      category === "all"
        ? activeProducts
        : activeProducts.filter((p) => p.category_id === category);
    return base.slice(0, 100);
  }, [activeProducts, category, hasManyProducts]);

  const add = useCallback(
    (p: Product) => {
      if (isWeightUnit(p.unit)) {
        if (!p.is_active) {
          toast.error(`"${p.name}" موقوف عن البيع`);
          return;
        }
        setScaleProduct(p);
        return;
      }
      const eff = getEffectiveProductPrice(p);
      const split = getProductStockSplit(p);
      const sellable = {
        ...p,
        price: eff.effectivePrice,
        originalPrice: eff.hasDiscount ? eff.originalPrice : undefined,
      };
      const batches = getProductBatchesLIFO(p.id);
      if (p.is_active && batches.length > 0) {
        const currentQty = lines
          .filter((l) => l.productId === p.id)
          .reduce((acc, l) => acc + l.quantity, 0);
        const nextQty = currentQty + 1;
        const allocations = allocateFromBatchesLIFO(
          p.id,
          nextQty,
          eff.effectivePrice,
          Number(p.cost ?? 0),
        );
        const nextLines = applyBatchAllocationsToCart(lines, sellable, allocations);
        setLines(nextLines);
        const splitCount = nextLines.filter((l) => l.productId === p.id).length;
        if (splitCount > 1 && lines.filter((l) => l.productId === p.id).length < splitCount) {
          toast.info(`"${p.name}": تم تقسيم الفاتورة تلقائياً إلى ${splitCount} بنود بأسعار الدفعات المختلفة.`);
        } else if (split.totalStock <= 0 || nextQty > split.totalStock) {
          toast.warning(
            `"${p.name}" نافذ من العرض والمخزن — يمكنك إضافته للفاتورة ولن تُطبع أو تُتم إلا بعد التوريد أو تعليقها.`,
          );
        }
        return;
      }
      const r = addToCart(lines, sellable, 1, { allowBackorder: true });
      if (r.ok) {
        setLines(r.lines);
        const newQty = r.lines.find((l) => l.productId === p.id)?.quantity ?? 1;
        if (split.totalStock <= 0 || newQty > split.totalStock) {
          toast.warning(
            `"${p.name}" نافذ من العرض والمخزن — يمكنك إضافته للفاتورة ولن تُطبع أو تُتم إلا بعد التوريد أو تعليقها.`,
          );
        }
        return;
      }
      toast.error(`"${p.name}" موقوف عن البيع`);
    },
    [lines],
  );

  // Listen to product selection from Omni-Search (Header)
  useEffect(() => {
    const handleAddFromOmni = (e: Event) => {
      const ce = e as CustomEvent<{ product: Product }>;
      if (ce.detail?.product) {
        add(ce.detail.product);
      }
    };
    window.addEventListener(ADD_TO_POS_CART_EVENT, handleAddFromOmni);
    return () => window.removeEventListener(ADD_TO_POS_CART_EVENT, handleAddFromOmni);
  }, [add]);

  const clearCart = () => {
    setLines([]);
    setDiscount(null);
  };

  const handleAddQuickItem = (item: CartLine) => {
    setLines((prev) => [...prev, item]);
  };

  const handleResumeHeldSale = (heldLines: CartLine[], heldDiscount: DiscountInput | null) => {
    setLines(heldLines);
    setDiscount(heldDiscount);
  };

  const updateQuantity = (
    productId: string,
    requestedQty: number,
    maxStock: number,
    name: string,
    batchId?: string | null,
    unitPrice?: number,
  ) => {
    if (
      requestedQty > maxStock &&
      !productId.startsWith("custom-") &&
      !productId.startsWith("service-")
    ) {
      toast.info(
        `المطلوب (${requestedQty}) يتجاوز المعروض/المتوفر (${maxStock}) من "${name}" — سيتم التحقق قبل الدفع.`,
      );
    }
    setLines((c) => {
      const sameProductCount = c.filter((x) => x.productId === productId).length;
      if (sameProductCount <= 1 || unitPrice === undefined) {
        return setLineQuantity(c, productId, requestedQty, { allowBackorder: true });
      }
      if (!Number.isFinite(requestedQty) || requestedQty <= 0) {
        return c.filter(
          (x) =>
            !(
              x.productId === productId &&
              (x.batchId ?? null) === (batchId ?? null) &&
              Math.abs(x.price - unitPrice) < 0.001
            ),
        );
      }
      return c.map((x) =>
        x.productId === productId &&
        (x.batchId ?? null) === (batchId ?? null) &&
        Math.abs(x.price - unitPrice) < 0.001
          ? { ...x, quantity: round2(requestedQty) }
          : x,
      );
    });
  };

  const stockValidation = useMemo(
    () => validateCartStockLocations(lines, effectiveProducts),
    [lines, effectiveProducts],
  );

  const openCheckoutWithStockCheck = useCallback(() => {
    if (!lines.length) return;
    if (!stockValidation.ok) {
      setDialog("stock-resolution");
      return;
    }
    setDialog("checkout");
  }, [lines.length, stockValidation.ok]);

  const handleAutoHoldStockInvoice = useCallback(async () => {
    if (!lines.length) return;
    try {
      await holdSale({
        lines,
        discount,
        note: "تحتاج توريد (صنف نافذ / نقص عرض)",
        shiftId: shift.id,
        heldByName: staff?.fullName ?? "كاشير",
      });
      toast.success("تم تعليق الفاتورة تلقائياً في الفواتير المؤقتة لحين توريد المخزون");
      setLines([]);
      setDiscount(null);
      void qc.invalidateQueries({ queryKey: ["held-sales"] });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }, [discount, lines, qc, shift.id, staff?.fullName]);

  // Resilient Global Barcode Scanner Listener: Catches barcode scans even when focus is anywhere on the screen
  useEffect(() => {
    let buffer = "";
    let lastKeyTime = Date.now();

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (dialog || receipt) return;
      const activeEl = document.activeElement;
      if (
        activeEl &&
        (activeEl.tagName === "INPUT" ||
          activeEl.tagName === "TEXTAREA" ||
          activeEl.getAttribute("contenteditable") === "true")
      ) {
        return;
      }

      const now = Date.now();
      if (now - lastKeyTime > 120) {
        buffer = "";
      }
      lastKeyTime = now;

      if (e.key === "Enter") {
        if (buffer.length >= 3) {
          e.preventDefault();
          const code = buffer.trim();
          buffer = "";
          const found = findByBarcode(activeProducts, code);
          if (found) {
            add(found);
            playScanBeep();
            toast.success(`تمت إضافة "${found.name}" بواسطة قارئ الباركود`);
          } else {
            toast.error(`لا يوجد منتج مطابق للباركود: ${code}`);
          }
        }
      } else if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
        buffer += e.key;
      }
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [dialog, receipt, activeProducts, add]);

  // Keyboard shortcuts (ignored while a window is open).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (dialog || receipt) return;
      if (e.key === "F3") {
        e.preventDefault();
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true }));
      } else if (e.key === "F4" && lines.length) {
        e.preventDefault();
        setDialog("discount");
      } else if (e.key === "F7" && lines.length) {
        e.preventDefault();
        setDialog("hold");
      } else if (e.key === "F8") {
        e.preventDefault();
        setQuickOpsTab("quick-item");
      } else if (e.key === "F9" && lines.length) {
        e.preventDefault();
        openCheckoutWithStockCheck();
      } else if (e.key === "Delete" && e.ctrlKey && lines.length) {
        e.preventDefault();
        setDialog("clear");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialog, receipt, lines.length, openCheckoutWithStockCheck]);

  const sell = useMutation({
    mutationFn: (p: {
      method: Parameters<typeof completeSale>[0]["method"];
      paid: number;
      customerId: string | null;
    }) =>
      completeSale({
        lines,
        discount: discountValue,
        method: p.method,
        paid: p.paid,
        customerId: p.customerId,
      }),
    onError: (e) => toast.error(errorMessage(e)),
  });

  const confirmSale = (p: {
    method: Parameters<typeof completeSale>[0]["method"];
    paid: number;
    customer: { id: string; name: string } | null;
  }) => {
    const snapshot = lines;
    sell.mutate(
      { method: p.method, paid: p.paid, customerId: p.customer?.id ?? null },
      {
        onSuccess: (r) => {
          const prefs = getStoreProfileSettings();
          const showDialog = prefs.showSaleCompletedDialog !== false;
          const nextReceipt = {
            invoiceNo: r.invoice_no,
            createdAt: new Date().toISOString(),
            cashierName: staff?.fullName ?? "",
            customerName: p.customer?.name ?? null,
            method: p.method,
            lines: snapshot,
            subtotal: r.subtotal,
            discount: r.discount,
            total: r.total,
            paid: r.paid_amount,
            change: r.change_amount,
          };
          if (showDialog) {
            setReceipt(nextReceipt);
          } else {
            toast.success(`تم البيع بنجاح — فاتورة #${r.invoice_no}`);
          }
          // Log per-product offer discounts separately so reports reflect true profit impact
          let prodDiscountSum = 0;
          let prodOriginalSum = 0;
          const byId = new Map(products.map((pr) => [pr.id, pr]));
          for (const line of snapshot) {
            const orig = byId.get(line.productId);
            if (orig) {
              const eff = getEffectiveProductPrice(orig);
              if (eff.hasDiscount) {
                prodDiscountSum += eff.discountPerUnit * line.quantity;
                prodOriginalSum += eff.originalPrice * line.quantity;
              }
            }
          }
          if (prodDiscountSum > 0) {
            recordProductDiscountSale(prodDiscountSum, prodOriginalSum);
          }

          setDialog(null);
          if (!getStoredMockUser()) deductDisplayStockAfterSale(snapshot, products);
          setLines([]);
          setDiscount(null);
          toast.success(`تم البيع — فاتورة رقم ${r.invoice_no}`);
          void qc.invalidateQueries({ queryKey: ["products"] });
          void qc.invalidateQueries({ queryKey: ["inventory-movements"] });
          void qc.invalidateQueries({ queryKey: ["pos-shift", shift.id] });
          void qc.invalidateQueries({ queryKey: ["sales"] });
          void qc.invalidateQueries({ queryKey: ["invoices"] });
          void qc.invalidateQueries({ queryKey: ["financial-report"] });
          void qc.invalidateQueries({ queryKey: ["today-sales"] });
          void qc.invalidateQueries({ queryKey: ["shift-sales"] });
        },
      },
    );
  };

  const totalItemCount = cartCount(lines);
  const treasurySummary = useMemo(
    () => computeShiftTreasurySummary(shift.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shift.id, treasuryVersion, sales.length],
  );
  const shiftCashSales = useMemo(
    () =>
      sales
        .filter((s) => s.payment_method === "cash")
        .reduce((a, s) => a + Number(s.total), 0),
    [sales],
  );
  const shiftWalletSales = useMemo(
    () =>
      sales
        .filter(
          (s) =>
            s.payment_method === "wallet" ||
            s.payment_method === "instapay" ||
            s.payment_method === "transfer",
        )
        .reduce((a, s) => a + Number(s.total), 0),
    [sales],
  );
  const openedMs = shift.opened_at ? new Date(shift.opened_at).getTime() : 0;
  const inCurrentShift = (iso?: string) => !openedMs || (iso ? new Date(iso).getTime() >= openedMs : false);
  const liveCashRefunds = useMemo(
    () =>
      getMockReturns()
        .filter((r) => r.refund_method === "cash" && inCurrentShift(r.created_at))
        .reduce((a, r) => a + Number(r.total), 0) +
      getMockExpenses()
        .filter((e) => e.kind === "expense" && e.method === "cash" && inCurrentShift(e.created_at))
        .reduce((a, e) => a + Number(e.amount), 0) +
      getMockSupplierPayments()
        .filter((p) => p.method === "cash" && inCurrentShift(p.created_at))
        .reduce((a, p) => a + Number(p.amount), 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shift.opened_at, treasuryVersion, sales.length],
  );
  const liveCashCollections = useMemo(
    () =>
      getMockCustomerPayments()
        .filter((p) => p.method === "cash" && inCurrentShift(p.created_at))
        .reduce((a, p) => a + Number(p.amount), 0) +
      getMockExpenses()
        .filter((e) => e.kind === "deposit" && e.method === "cash" && inCurrentShift(e.created_at))
        .reduce((a, e) => a + Number(e.amount), 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shift.opened_at, treasuryVersion, sales.length],
  );
  const liveCash = round2(
    (Number(shift.opening_cash) || 0) +
      shiftCashSales +
      liveCashCollections -
      liveCashRefunds +
      treasurySummary.opsCashDelta,
  );
  const liveWallet = round2((Number(shift.opening_wallet) || 0) + shiftWalletSales + treasurySummary.walletDelta);
  const liveMachine = round2((Number(shift.opening_machine) || 0) + treasurySummary.machineDelta);
  const refreshTreasury = () => {
    setTreasuryVersion((v) => v + 1);
    // Service fees are part of estimated net profit; refresh dashboard and reports immediately.
    void qc.invalidateQueries({ queryKey: ["expenses"] });
    void qc.invalidateQueries({ queryKey: ["pos-shift-sales"] });
    void qc.invalidateQueries({ queryKey: ["financial-report"] });
    void qc.invalidateQueries({ queryKey: ["invoices"] });
  };

  return (
    <div className="page-container space-y-4">
      {/* ── Collapsible Shift Status Bar (Ultra Compact by Default) ── */}
      <div className="rounded-2xl border border-border bg-surface shadow-xs transition-all duration-200 overflow-hidden">
        {/* Compact Strip Header (Always visible, sleek and minimal) */}
        <div className="flex items-center justify-between px-4 py-2 bg-surface-subtle/50">
          <div className="flex items-center gap-2.5">
            <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <ShoppingCart className="size-4" />
            </span>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-foreground">الوردية نشطة</span>
              <span className="size-1.5 rounded-full bg-success animate-pulse" />
              <span className="text-[11px] text-muted-foreground hidden sm:inline">
                · {staff?.fullName ?? "الكاشير"}
                {shift.opened_at ? ` · مفتوحة منذ ${formatDateTime(shift.opened_at)}` : ""}
              </span>
            </div>
            <div className="hidden md:flex items-center gap-1.5 text-xs font-bold ms-2">

              <button
                type="button"
                onClick={() => setQuickOpsTab("wallet")}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-foreground/20 bg-card px-3 text-foreground shadow-sm hover:bg-accent hover:border-foreground/30 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="تحويل محفظة"
              >
                <Wallet className="size-4 text-primary shrink-0" />
                <span className="text-muted-foreground font-semibold">المحفظة</span>
                <Money value={liveWallet} className="text-xs font-bold text-foreground" />
              </button>
              <MetricInfo
                title="رصيد المحفظة"
                summary="الرصيد المسجل داخل المحفظة الإلكترونية خلال الوردية الحالية."
                formula="رصيد المحفظة = رصيد بداية الوردية + تحصيلات المحفظة − التحويلات المرسلة للعميل + التحويلات المستلمة من العميل والعمولات."
                details={[
                  "استلام العميل على المحفظة يزيد رصيدها ويخصم ما تم دفعه له نقدًا من الدرج.",
                  "إرسال مبلغ من المحفظة للعميل يخصم المبلغ من الرصيد ويزيد الكاش المحصل.",
                  "يجب مطابقة هذا الرصيد مع الرصيد الفعلي في تطبيق المحفظة.",
                ]}
              />
              <button
                type="button"
                onClick={() => setTreasuryDialog("machine")}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-foreground/20 bg-card px-3 text-foreground shadow-sm hover:bg-accent hover:border-foreground/30 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="معاملات المكنة"
              >
                <Smartphone className="size-4 text-foreground/80 shrink-0" />
                <span className="text-muted-foreground font-semibold">المكنة</span>
                <Money value={liveMachine} className="text-xs font-bold text-foreground" />
              </button>
              <button
                type="button"
                onClick={() => setTreasuryHistoryOpen(true)}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-xs font-bold text-foreground transition-colors hover:bg-accent"
                title="سجل حركات الخزينة والماكينة"
              >
                <History className="size-3.5" />
                <span>السجل</span>
              </button>
              <MetricInfo
                title="رصيد المكنة"
                summary="الرصيد المتاح المسجل لخدمات الشحن ودفع الفواتير."
                formula="رصيد المكنة = رصيد بداية الوردية + التغذية من الدرج أو الإيداع الخارجي − قيمة الخدمات المنفذة − المصروفات المسجلة على المكنة."
                details={[
                  "قيمة كل معاملة تخصم من رصيد المكنة، بينما المبلغ المحصل والعمولة يدخلان في درج الكاش حسب نوع الخدمة.",
                  "العمولة فقط تُحسب ربحًا؛ مبلغ الخدمة الأساسي ليس ربحًا.",
                  "يُطابق الرقم مع الرصيد الفعلي في حساب المكنة لدى مزود الخدمة.",
                ]}
              />

            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {/* Compact Returns & Exchange Quick Button */}
            <Button
              variant="ghost"
              size="sm"
              asChild
              className="h-7 px-2.5 text-xs font-semibold text-muted-foreground hover:text-warning hover:bg-warning/10 border border-border/60 rounded-lg gap-1"
              title="فتح شاشة المرتجعات والاستبدال"
            >
              <Link to="/returns">
                <RotateCcw className="size-3" />
                <span>المرتجعات</span>
              </Link>
            </Button>

            {heldSales.length > 0 && (
              <Button
                variant="default"
                size="sm"
                onClick={() => setDialog("held")}
                className="h-7 text-xs bg-warning hover:bg-warning/90 text-warning-foreground font-bold px-2.5 gap-1 shadow-2xs"
              >
                <Layers className="size-3" />
                <span>المؤجلة</span>
                <span className="rounded-full bg-warning-foreground/20 px-1 text-[10px] num">
                  {heldSales.length}
                </span>
              </Button>
            )}

            {/* Collapse / Expand Toggle Arrow */}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShiftBarExpanded((prev) => !prev)}
              className="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground gap-1 border border-border/60 hover:border-border rounded-lg transition"
              title={shiftBarExpanded ? "طي تفاصيل الوردية" : "إظهار تفاصيل الوردية وإغلاقها"}
            >
              <span className="text-[11px] font-medium hidden sm:inline">
                {shiftBarExpanded ? "إخفاء التفاصيل" : "تفاصيل الوردية"}
              </span>
              {shiftBarExpanded ? (
                <ChevronUp className="size-3.5" />
              ) : (
                <ChevronDown className="size-3.5" />
              )}
            </Button>
          </div>
        </div>

        {/* Collapsible Expanded Details Panel */}
        {shiftBarExpanded && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 bg-surface animate-in fade-in duration-150">
            <div className="text-xs text-muted-foreground">
              مفتوحة منذ {formatDateTime(shift.opened_at)} · الكاشير:{" "}
              {staff?.fullName ?? "المستخدم الحالي"}
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-2">
                <div className="rounded-xl border border-border bg-surface-subtle px-3 py-1 text-xs">
                  <span className="inline-flex items-center gap-1 text-muted-foreground text-[10px]">
                    <span>عهدة البداية</span>
                    <MetricInfo
                      title="عهدة بداية الوردية"
                      summary="النقد الذي استلمه الكاشير في الدرج عند بدء الوردية."
                      formula="عهدة البداية = القيمة التي أدخلها المسؤول عند فتح الوردية."
                      note="ليست مبيعات ولا ربحًا؛ إنها رصيد نقدي افتتاحي تتم مطابقته عند إغلاق الوردية."
                    />
                  </span>
                  <span className="font-bold text-foreground num">
                    <Money value={shift.opening_cash} />
                  </span>
                </div>
                <div className="rounded-xl border border-border bg-surface-subtle px-3 py-1 text-xs">
                  <span className="inline-flex items-center gap-1 text-muted-foreground text-[10px]">
                    <span>مبيعات الوردية ({formatNumber(sales.length)} فاتورة)</span>
                    <MetricInfo
                      title="مبيعات الوردية"
                      summary="قيمة فواتير البيع المسجلة على الوردية المفتوحة حاليًا."
                      formula="مبيعات الوردية = مجموع إجمالي فواتير الوردية بعد خصم خصم الفاتورة وقبل طرح المرتجعات."
                      details={[
                        "لا تشمل حركات الخزينة مثل تغذية المكنة أو تحويل المحفظة.",
                        "المرتجعات تُعرض وتُخصم بشكل مستقل عند حساب صافي المستحقات.",
                      ]}
                    />
                  </span>
                  <span className="font-bold text-primary num">
                    <Money value={shiftTotal} />
                  </span>
                </div>
              </div>

              <Button
                variant="secondary"
                size="sm"
                onClick={() => setDialog("close")}
                className="gap-1.5 text-xs font-bold text-destructive hover:bg-destructive/10 border border-destructive/20"
              >
                <LockKeyhole className="size-3.5" />
                <span>إغلاق الوردية</span>
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* ── Main Workspace: Catalog (Right) + Locked Fixed Cart (Left) ── */}
      <div
        className={cn(
          "grid gap-4 transition-all duration-300 lg:h-[calc(100dvh-11.5rem)] lg:overflow-hidden",
          isSidebarCollapsed
            ? "lg:grid-cols-[minmax(0,1fr)_520px] xl:grid-cols-[minmax(0,1fr)_580px] 2xl:grid-cols-[minmax(0,1fr)_640px]"
            : "lg:grid-cols-[minmax(0,1fr)_450px] xl:grid-cols-[minmax(0,1fr)_500px] 2xl:grid-cols-[minmax(0,1fr)_560px]",
        )}
      >
        {/* ── Products Catalog Panel (Fixed Filter Bar + Independent Scroll) ── */}
        <div className="flex flex-col gap-2.5 lg:h-full lg:min-h-0">
          {/* Back button when browsing inside a category */}
          {category !== "all" && (
            <div className="shrink-0 flex items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3 py-2">
              <button
                type="button"
                onClick={() => setCategory("all")}
                className="inline-flex items-center gap-1.5 text-xs font-extrabold text-primary hover:underline"
              >
                <ArrowRight className="size-4" />
                <span>رجوع للأصناف</span>
              </button>
              <span className="text-xs font-bold text-foreground">
                {categories.find((c) => c.id === category)?.name ?? "المنتجات"} (
                {categoryCounts[category] ?? 0})
              </span>
            </div>
          )}

          <div className="flex-1 min-h-0 overflow-y-auto scrollbar-thin pe-1">
            {category === "all" && categories.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3 pb-2">
                {[...categories]
                  .sort((a, b) => {
                    const aPin = pinnedCats.includes(a.id) ? 1 : 0;
                    const bPin = pinnedCats.includes(b.id) ? 1 : 0;
                    if (aPin !== bPin) return bPin - aPin;
                    const aUse = catUsage[a.id] ?? 0;
                    const bUse = catUsage[b.id] ?? 0;
                    if (aUse !== bUse) return bUse - aUse;
                    return (categoryCounts[b.id] ?? 0) - (categoryCounts[a.id] ?? 0);
                  })
                  .map((c) => {
                    const catProducts = activeProducts.filter((p) => p.category_id === c.id);
                    const count = catProducts.length;
                    const outCount = catProducts.filter(
                      (p) => getProductStockSplit(p).totalStock <= 0,
                    ).length;
                    const lowCount = catProducts.filter((p) => {
                      const s = getProductStockSplit(p).totalStock;
                      return s > 0 && s <= p.min_stock;
                    }).length;
                    const isPinned = pinnedCats.includes(c.id);
                    const iconMeta = resolveProductIcon(c.name, null, getStoredCategoryIcon(c.id));
                    return (
                      <div
                        key={c.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => openCategoryWithTrack(c.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            openCategoryWithTrack(c.id);
                          }
                        }}
                        className={cn(
                          "group relative flex flex-col items-center justify-center gap-2 rounded-2xl border p-5 text-center shadow-2xs transition cursor-pointer active:scale-[0.99]",
                          isPinned
                            ? "border-primary/50 bg-primary/5 hover:bg-primary/10"
                            : "border-border bg-surface hover:border-primary/50 hover:bg-primary/5",
                        )}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            togglePinCategory(c.id);
                          }}
                          title={isPinned ? "إلغاء تثبيت الصنف" : "تثبيت الصنف في الأعلى"}
                          className={cn(
                            "absolute top-2.5 end-2.5 flex size-7 items-center justify-center rounded-lg border transition",
                            isPinned
                              ? "border-primary/40 bg-primary text-primary-foreground"
                              : "border-border/70 bg-surface-subtle/80 text-muted-foreground opacity-70 hover:opacity-100 hover:text-primary hover:border-primary/40",
                          )}
                        >
                          <Pin className="size-3.5" />
                        </button>

                        <span
                          className={cn(
                            "flex size-12 items-center justify-center rounded-2xl transition",
                            iconMeta.bgClass,
                          )}
                        >
                          {iconMeta.render("size-6")}
                        </span>
                        <span className="text-sm font-extrabold text-foreground leading-tight line-clamp-2">
                          {c.name}
                        </span>
                        <div className="flex flex-wrap items-center justify-center gap-1">
                          <span className="rounded-full bg-surface-subtle px-2.5 py-0.5 text-[11px] font-bold text-muted-foreground num">
                            {count} منتج
                          </span>
                          {outCount > 0 && (
                            <span className="rounded-full bg-destructive/10 border border-destructive/25 px-2 py-0.5 text-[10px] font-bold text-destructive num">
                              نفذ {outCount}
                            </span>
                          )}
                          {lowCount > 0 && (
                            <span className="rounded-full bg-amber-500/10 border border-amber-500/25 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300 num">
                              قرب النفاد {lowCount}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            ) : displayedProducts.length === 0 ? (
              <div className="rounded-2xl border border-border bg-surface p-10">
                <EmptyState
                  icon={PackageSearch}
                  title={
                    hasManyProducts && category === "all"
                      ? "اختر تصنيفاً أو امسح الباركود"
                      : products.length
                        ? "لا توجد منتجات في هذا التصنيف"
                        : "لا توجد منتجات مسجلة"
                  }
                  description={
                    hasManyProducts && category === "all"
                      ? "لعرض المنتجات بسرعة، اختر أحد التصنيفات بالأعلى أو اضغط F3 للبحث أو استخدم قارئ الباركود."
                      : products.length
                        ? "جرّب اختيار تصنيف آخر"
                        : "أضف منتجاتك من شاشة إدارة المنتجات أولاً للبدء في البيع"
                  }
                />
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {displayedProducts.map((p) => {
                  const cartLine = lines.find((l) => l.productId === p.id);
                  const inCartQty = cartLine?.quantity ?? 0;
                  const inCart = inCartQty > 0;
                  const split = getProductStockSplit(p);
                  const outOfStock = split.totalStock <= 0;
                  const lowStock = !outOfStock && split.displayStock <= p.min_stock;
                  const iconMeta = productIconMap.get(p.id) ?? resolveProductIcon(p.name, p.id);
                  const eff = getEffectiveProductPrice(p);

                  return (
                    <div
                      key={p.id}
                      onClick={() => add(p)}
                      className={cn(
                        "group flex items-center gap-3 border-b border-border/60 px-2 py-3 transition-colors duration-150 select-none cursor-pointer",
                        outOfStock
                          ? "border-destructive/30 bg-destructive/5 hover:border-destructive/60"
                          : "bg-transparent hover:bg-surface-subtle/70 active:bg-surface-subtle",
                        inCart && !outOfStock
                          ? "border-primary ring-1 ring-primary/25 bg-primary-soft/15"
                          : lowStock && !outOfStock
                            ? "border-warning/50 hover:border-warning"
                            : "",
                      )}
                    >
                      {/* 1. Product Icon / Emoji */}
                      <div
                        className={cn(
                          "flex size-10 items-center justify-center rounded-xl border shrink-0 transition-transform group-hover:scale-105",
                          iconMeta.bgClass,
                        )}
                      >
                        {iconMeta.render("size-6")}
                      </div>

                      {/* 2. Product Name + Discount Badge */}
                      <div className="min-w-0 flex-1 flex items-center gap-1.5">
                        <h3 className="text-sm font-extrabold text-foreground truncate">
                          {p.name}
                        </h3>
                        {isWeightUnit(p.unit) && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-info/15 px-1.5 py-0.5 text-[9px] font-extrabold text-info border border-info/30">
                            <Scale className="size-2.5" />
                            كيلو
                          </span>
                        )}
                        {eff.hasDiscount && (
                          <span className="inline-flex shrink-0 items-center rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-extrabold text-violet-700 dark:text-violet-300 border border-violet-500/30">
                            خصم
                          </span>
                        )}
                        {inCart && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground">
                            <Check className="size-2.5" />
                            <span className="num">{qty(inCartQty)}</span>
                          </span>
                        )}
                      </div>

                      {/* Divider */}
                      <span className="h-6 w-px bg-border/80 shrink-0" aria-hidden />

                      {/* 3. Inline Price (Before + After Discount on the same horizontal line) */}
                      <div className="shrink-0 flex items-center gap-2">
                        {eff.hasDiscount ? (
                          <>
                            <span className="text-[11px] text-muted-foreground line-through num">
                              {formatNumber(eff.originalPrice)}
                            </span>
                            <Money
                              value={eff.effectivePrice}
                              className="text-base font-black text-emerald-600 dark:text-emerald-400"
                            />
                          </>
                        ) : (
                          <Money value={p.price} className="text-base font-black text-primary" />
                        )}
                      </div>

                      {/* Divider */}
                      <span className="h-6 w-px bg-border/80 shrink-0" aria-hidden />

                      {/* 4. Available Quantity (Display + Warehouse) */}
                      <div className="shrink-0 min-w-[82px] flex flex-col items-center gap-0.5">
                        {outOfStock ? (
                          <span className="rounded-full bg-destructive/15 px-2.5 py-0.5 text-[11px] font-extrabold text-destructive border border-destructive/20">
                            نفد (اضغط للإضافة)
                          </span>
                        ) : lowStock ? (
                          <span className="rounded-full bg-warning/20 px-2.5 py-0.5 text-[11px] font-extrabold text-warning border border-warning/30 num">
                            عرض: {qty(split.displayStock)} {shortUnit(p.unit)}
                          </span>
                        ) : (
                          <span className="rounded-full bg-surface-subtle px-2.5 py-0.5 text-[11px] font-semibold text-foreground/80 border border-border/60 num">
                            عرض: {qty(split.displayStock)} {shortUnit(p.unit)}
                          </span>
                        )}
                        {split.warehouseStock > 0 && (
                          <span className="text-[10px] font-bold text-primary num">
                            مخزن: {qty(split.warehouseStock)}
                          </span>
                        )}
                      </div>

                      {/* 5. Add Button */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!outOfStock) add(p);
                        }}
                        aria-label={`إضافة ${p.name}`}
                        className={cn(
                          "flex size-9 shrink-0 items-center justify-center rounded-xl transition-all duration-150",
                          outOfStock
                            ? "bg-muted text-muted-foreground cursor-not-allowed"
                            : inCart
                              ? "bg-primary text-primary-foreground shadow-xs hover:bg-primary/90"
                              : "bg-surface-subtle border border-border text-foreground group-hover:bg-primary group-hover:text-primary-foreground group-hover:border-primary",
                        )}
                      >
                        <Plus className="size-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* ── Cart / Invoice Panel (Locked Fixed Height, Maximum Items Space) ── */}
        <div className="flex flex-col overflow-hidden bg-surface/60 border-s border-border lg:h-full lg:min-h-0">
          {/* Ultra-Compact Top Bar: Count + Quick Item + Hold + Clear */}
          <div className="flex items-center justify-between gap-1.5 border-b border-border bg-surface-subtle/50 px-2.5 py-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <ShoppingCart className="size-4" />
              </span>
              <span className="text-xs font-extrabold text-foreground truncate num">
                {lines.length > 0 ? `${lines.length} صنف (${qty(totalItemCount)})` : "السلة فارغة"}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                type="button"
                size="sm"
                onClick={() => setTreasuryDialog("machine")}
                className="h-8 px-3.5 text-xs font-bold gap-1.5 bg-primary text-primary-foreground shadow-sm hover:bg-primary/90"
                title="معاملات المكنة (شحن / كروت / فواتير)"
              >
                <Smartphone className="size-4" />
                <span>المكنة</span>
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setQuickOpsTab("quick-item")}
                className="h-8 px-3 text-xs font-bold gap-1.5 bg-card border-foreground/25 text-foreground shadow-sm hover:bg-accent"
                title="منتج مؤقت / تحويل محفظة / تغذية ومصروف (F8)"
              >
                <Layers className="size-4 text-primary" />
                <span>عمليات سريعة</span>
              </Button>

              <button
                type="button"
                disabled={!lines.length}
                onClick={() => setDialog("hold")}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-foreground/25 bg-card px-2.5 text-xs font-bold text-foreground shadow-sm hover:bg-accent transition-colors disabled:opacity-40 cursor-pointer"
                title="تأجيل الفاتورة (F7)"
              >
                <PauseCircle className="size-3" />
                <span>تأجيل</span>
              </button>

              {lines.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDialog("clear")}
                  className="flex items-center gap-1 rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-1 text-[11px] font-bold text-destructive shadow-2xs hover:bg-destructive hover:text-destructive-foreground transition-colors"
                  title="تفريغ الفاتورة (Ctrl+Del)"
                >
                  <Trash2 className="size-3" />
                  <span>تفريغ</span>
                </button>
              )}
            </div>
          </div>

          {/* Cart Item Rows */}
          <div className="scrollbar-thin flex-1 overflow-y-auto p-3 space-y-2">
            {lines.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 py-16 text-center text-muted-foreground">
                <div className="flex size-14 items-center justify-center rounded-2xl bg-surface-subtle border border-border">
                  <Package className="size-7 text-muted-foreground/40" />
                </div>
                <div>
                  <p className="text-sm font-bold text-foreground">السلة فارغة حالياً</p>
                  <p className="text-xs text-muted-foreground mt-1 max-w-[200px]">
                    اضغط على أي منتج من القائمة أو امسح الباركود لبدء الفاتورة
                  </p>
                </div>
              </div>
            ) : (
              lines.map((l) => {
                const isMaxStock =
                  l.quantity >= l.stock &&
                  !l.productId.startsWith("custom-") &&
                  !l.productId.startsWith("service-");
                const iconMeta = resolveProductIcon(l.name, l.productId);
                return (
                  <div
                    key={`${l.productId}::${l.batchId ?? 'base'}::${l.price}`}
                    className="flex items-center gap-2.5 border-b border-border/60 bg-transparent px-2 py-2.5 hover:bg-surface-subtle/60 transition"
                  >
                    {/* Icon */}
                    <div
                      className={cn(
                        "hidden sm:flex size-8 items-center justify-center rounded-lg border shrink-0",
                        iconMeta.bgClass,
                      )}
                    >
                      {iconMeta.render("size-4.5")}
                    </div>

                    {/* Name & Unit Price (Shows original crossed-out price if discounted) */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs sm:text-sm font-bold text-foreground truncate">
                          {l.name}
                        </p>
                        {l.originalPrice && l.originalPrice > l.price && (
                          <span className="shrink-0 rounded-full bg-violet-500/15 px-1.5 py-0 text-[9px] font-extrabold text-violet-700 dark:text-violet-300 border border-violet-500/30">
                            خصم
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span className="text-[11px] text-muted-foreground num">
                          سعر القطعة:{" "}
                          <strong className="text-foreground">{formatNumber(l.price)} ج.م</strong>
                        </span>
                        {l.originalPrice && l.originalPrice > l.price && (
                          <span className="text-[10px] text-muted-foreground/75 line-through num">
                            {formatNumber(l.originalPrice)} ج.م
                          </span>
                        )}
                        {isMaxStock && (
                          <span className="text-[10px] font-bold text-warning bg-warning/10 rounded px-1 py-0.2">
                            أقصى كمية
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Stepper */}
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`إنقاص ${l.name}`}
                        onClick={() =>
                          updateQuantity(
                            l.productId,
                            round2(l.quantity - (isWeightUnit(l.unit) ? 0.25 : 1)),
                            l.stock,
                            l.name,
                            l.batchId ?? null,
                            l.price,
                          )
                        }
                        className="size-7 rounded-lg border border-border bg-surface flex items-center justify-center text-foreground hover:bg-surface-subtle active:scale-95 transition"
                      >
                        <Minus className="size-3" />
                      </button>

                      <input
                        aria-label={`كمية ${l.name}`}
                        className="num h-7 w-12 rounded-lg border border-border bg-surface-subtle px-1 text-center text-xs font-bold text-foreground focus:outline-none focus:ring-1 focus:ring-primary focus:bg-surface"
                        type="number"
                        min="0"
                        step="any"
                        value={l.quantity}
                        onChange={(e) =>
                          updateQuantity(
                            l.productId,
                            Number(e.target.value),
                            l.stock,
                            l.name,
                            l.batchId ?? null,
                            l.price,
                          )
                        }
                      />

                      <button
                        type="button"
                        aria-label={`زيادة ${l.name}`}
                        disabled={isMaxStock}
                        onClick={() =>
                          updateQuantity(
                            l.productId,
                            round2(l.quantity + (isWeightUnit(l.unit) ? 0.25 : 1)),
                            l.stock,
                            l.name,
                            l.batchId ?? null,
                            l.price,
                          )
                        }
                        className="size-7 rounded-lg border border-border bg-surface flex items-center justify-center text-foreground hover:bg-surface-subtle active:scale-95 transition disabled:opacity-40"
                      >
                        <Plus className="size-3" />
                      </button>
                    </div>

                    {/* Line Total & Remove */}
                    <div className="flex items-center gap-1.5 shrink-0 border-s border-border/60 ps-2">
                      <Money
                        value={lineTotal(l)}
                        className="text-xs sm:text-sm font-black text-primary min-w-[54px] justify-end"
                      />
                      <button
                        type="button"
                        aria-label={`حذف ${l.name}`}
                        onClick={() => setLines((c) => c.filter((x) => !(x.productId === l.productId && (x.batchId ?? null) === (l.batchId ?? null) && Math.abs(x.price - l.price) < 0.001)))}
                        className="size-6 flex items-center justify-center rounded-md text-muted-foreground/60 hover:text-destructive hover:bg-destructive/10 transition"
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Cart Financial Summary & Checkout */}
          <div className="border-t border-border bg-surface p-3 space-y-2">
            {/* Slim Subtotal + Discount Row */}
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-muted-foreground">
                <span>المجموع الفرعي:</span>
                <Money value={subtotal} className="font-bold text-foreground text-xs" />
              </div>

              <div className="flex items-center gap-1.5">
                {discountValue > 0 && (
                  <Money value={-discountValue} tone="negative" className="text-xs font-bold" />
                )}
                <button
                  type="button"
                  disabled={!lines.length}
                  onClick={() => setDialog("discount")}
                  className="flex items-center gap-1 rounded-lg border border-violet-500/35 bg-violet-500/10 px-2.5 py-0.5 text-[11px] font-extrabold text-violet-700 dark:text-violet-300 shadow-2xs hover:bg-violet-500/20 transition-colors disabled:opacity-40"
                >
                  <BadgePercent className="size-3" />
                  <span>{discountValue > 0 ? "تعديل الخصم" : "خصم"}</span>
                </button>
              </div>
            </div>

            {/* Total Highlight Box */}
            <div className="flex items-center justify-between rounded-xl border border-primary/25 bg-primary-soft/30 px-3.5 py-2">
              <span className="text-sm font-extrabold text-foreground">الإجمالي الكلي</span>
              <Money value={total} className="text-xl sm:text-2xl font-black text-primary" />
            </div>

            {/* Checkout Action Button + Collapsible Shortcuts Trigger */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!lines.length}
                onClick={openCheckoutWithStockCheck}
                className={cn(
                  "flex flex-1 items-center justify-center gap-2 rounded-xl py-3 text-sm sm:text-base font-black transition-all duration-200 shadow-md",
                  lines.length
                    ? "bg-success text-success-foreground hover:bg-success/90 hover:shadow-lg active:scale-[0.99] cursor-pointer"
                    : "bg-surface-subtle text-muted-foreground border border-border cursor-not-allowed",
                )}
              >
                <CreditCard className="size-4 sm:size-5" />
                <span>إتمام عملية الدفع</span>
                <kbd
                  className={cn(
                    "rounded border px-1.5 py-0.5 text-[10px] font-bold",
                    lines.length
                      ? "border-success-foreground/40 bg-success-foreground/10"
                      : "border-border",
                  )}
                >
                  F9
                </kbd>
              </button>

              <button
                type="button"
                onClick={() => setShowShortcuts((v) => !v)}
                title="إظهار / إخفاء اختصارات لوحة المفاتيح"
                className="flex h-11 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-subtle px-2.5 text-[11px] font-bold text-muted-foreground hover:text-foreground transition"
              >
                ؟
              </button>
            </div>

            {/* Collapsible Keyboard Shortcuts Hint Bar */}
            {showShortcuts && (
              <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 pt-1.5 text-[10px] text-muted-foreground border-t border-border/50 animate-in fade-in duration-150">
                <span>
                  <kbd className="font-bold text-foreground">F3</kbd> بحث
                </span>
                <span>·</span>
                <span>
                  <kbd className="font-bold text-foreground">F4</kbd> خصم
                </span>
                <span>·</span>
                <span>
                  <kbd className="font-bold text-foreground">F7</kbd> تأجيل
                </span>
                <span>·</span>
                <span>
                  <kbd className="font-bold text-foreground">F8</kbd> صنف سريع
                </span>
                <span>·</span>
                <span>
                  <kbd className="font-bold text-foreground">F9</kbd> دفع
                </span>
                <span>·</span>
                <span>
                  <kbd className="font-bold text-foreground">Ctrl+Del</kbd> تفريغ
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {dialog === "discount" && (
        <DiscountDialog
          open
          onOpenChange={(o) => !o && setDialog(null)}
          subtotal={subtotal}
          current={discount}
          roles={roles}
          maxPercent={settings.cashierMaxDiscountPercent}
          onApply={setDiscount}
        />
      )}
      {dialog === "stock-resolution" && (
        <StockResolutionDialog
          open
          onOpenChange={(o) => !o && setDialog(null)}
          issues={stockValidation.issues}
          products={products}
          onResolvedContinue={() => setDialog("checkout")}
          onAutoHoldInvoice={() => void handleAutoHoldStockInvoice()}
        />
      )}
      {dialog === "checkout" && (
        <CheckoutDialog
          open
          onOpenChange={(o) => !o && setDialog(null)}
          total={total}
          customers={customers}
          pending={sell.isPending}
          onConfirm={confirmSale}
        />
      )}
      {dialog === "hold" && (
        <HoldSaleDialog
          open
          onOpenChange={(o) => !o && setDialog(null)}
          lines={lines}
          discount={discount}
          shiftId={shift.id}
          staffName={staff?.fullName}
          onHoldSuccess={clearCart}
        />
      )}
      {dialog === "held" && (
        <HeldSalesDialog
          open
          onOpenChange={(o) => !o && setDialog(null)}
          products={products}
          onSelectHeld={handleResumeHeldSale}
        />
      )}
      {dialog === "quick-item" && (
        <QuickItemDialog
          open
          onOpenChange={(o) => !o && setDialog(null)}
          onAdd={handleAddQuickItem}
        />
      )}
      <TreasuryHistoryDialog
        open={treasuryHistoryOpen}
        onOpenChange={setTreasuryHistoryOpen}
        canVoid={canManageExpenses}
        actorName={staff?.fullName ?? "إدارة النظام"}
        onSaved={refreshTreasury}
      />
      <MachineTransactionDialog
        open={treasuryDialog === "machine"}
        onOpenChange={(o) => !o && setTreasuryDialog(null)}
        shiftId={shift.id}
        currentCash={liveCash}
        currentWallet={liveWallet}
        currentMachine={liveMachine}
        cashierName={staff?.fullName ?? "الكاشير"}
        onSaved={refreshTreasury}
      />
      {dialog === "close" && (
        <CloseShiftDialog
          open
          onOpenChange={(o) => !o && setDialog(null)}
          shift={shift}
          sales={sales}
        />
      )}
      <QuickOperationsDialog
        open={quickOpsTab !== null}
        onOpenChange={(o) => !o && setQuickOpsTab(null)}
        initialTab={quickOpsTab ?? "quick-item"}
        shiftId={shift.id}
        currentCash={liveCash}
        currentWallet={liveWallet}
        currentMachine={liveMachine}
        cashierName={staff?.fullName ?? "الكاشير"}
        onAddQuickItem={handleAddQuickItem}
        onSaved={refreshTreasury}
        canManageExpenses={canManageExpenses}
      />
      <CashDrawerDialog
        open={drawerDetailsOpen}
        onOpenChange={setDrawerDetailsOpen}
        shift={shift}
        onCloseShiftRequest={() => setDialog("close")}
      />
      <ConfirmDialog
        open={dialog === "clear"}
        onOpenChange={(o) => !o && setDialog(null)}
        title="تفريغ السلة؟"
        description="سيتم حذف كل المنتجات من السلة الحالية."
        confirmLabel="تفريغ"
        tone="danger"
        onConfirm={() => {
          clearCart();
          setDialog(null);
        }}
      />

      <Dialog
        open={!!receipt}
        onOpenChange={(o) => {
          if (!o) {
            setReceipt(null);
          }
        }}
      >
        <DialogContent
          className="sm:max-w-md p-0 overflow-hidden gap-0"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.stopPropagation();
              setReceipt(null);
            }
          }}
        >
          <DialogHeader className="border-b border-border bg-emerald-500/10 px-5 py-3.5 pe-12 text-start">
            <DialogTitle className="flex flex-wrap items-center gap-2 text-base font-extrabold text-emerald-700 dark:text-emerald-300">
              <span>تم البيع بنجاح</span>
              {receipt && (
                <span className="rounded-full bg-emerald-600/15 px-2.5 py-0.5 text-xs font-bold num text-emerald-800 dark:text-emerald-200">
                  <Money value={receipt.total} />
                </span>
              )}
            </DialogTitle>
            <DialogDescription className="mt-0.5 text-xs">
              {receipt
                ? `فاتورة #${receipt.invoiceNo} — اضغط Enter أو «بيع جديد» للإغلاق السريع`
                : "اضغط Enter للإغلاق أو اطبع الإيصال."}
            </DialogDescription>
          </DialogHeader>

          {/* White 58mm thermal receipt preview */}
          <div className="max-h-[48dvh] overflow-y-auto no-scrollbar bg-surface-subtle/50 p-4">
            <div
              style={{ colorScheme: "light" }}
              className="mx-auto max-w-[235px] rounded-md border border-neutral-200 bg-white text-black p-2.5 shadow-md ring-1 ring-black/5"
            >
              {receipt && <Receipt data={receipt} />}
            </div>
          </div>

          {/* Bottom action bar (buttons underneath the receipt, Enter closes instead of printing) */}
          <div className="grid grid-cols-2 gap-2 border-t border-border bg-surface p-3.5">
            <Button
              type="button"
              variant="secondary"
              className="w-full justify-center font-bold"
              autoFocus
              onClick={() => setReceipt(null)}
            >
              بيع جديد (Enter)
            </Button>
            <Button
              type="button"
              className="w-full justify-center font-bold bg-blue-600 text-white hover:bg-blue-700"
              onClick={() => window.print()}
            >
              <Printer className="size-4" />
              <span>طباعة الإيصال</span>
            </Button>
            {receipt && (
              <>
                <Button
                  type="button"
                  className="w-full justify-center font-bold bg-emerald-600 text-white hover:bg-emerald-700"
                  onClick={() => {
                    const txt = formatInvoiceShareText({
                      storeName: getStoreProfileSettings().storeName || "LIV Cashier",
                      invoiceNo: receipt.invoiceNo,
                      createdAt: receipt.createdAt,
                      cashierName: receipt.cashierName,
                      customerName: receipt.customerName,
                      methodLabel: PAYMENT_LABELS[receipt.method],
                      lines: receipt.lines,
                      subtotal: receipt.subtotal,
                      discount: receipt.discount,
                      total: receipt.total,
                      paid: receipt.paid,
                      change: receipt.change,
                    });
                    shareInvoiceViaWhatsApp(txt);
                  }}
                >
                  واتساب
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full justify-center font-bold"
                  onClick={async () => {
                    const txt = formatInvoiceShareText({
                      storeName: getStoreProfileSettings().storeName || "LIV Cashier",
                      invoiceNo: receipt.invoiceNo,
                      createdAt: receipt.createdAt,
                      cashierName: receipt.cashierName,
                      customerName: receipt.customerName,
                      methodLabel: PAYMENT_LABELS[receipt.method],
                      lines: receipt.lines,
                      subtotal: receipt.subtotal,
                      discount: receipt.discount,
                      total: receipt.total,
                      paid: receipt.paid,
                      change: receipt.change,
                    });
                    const res = await shareInvoiceExternal(`فاتورة #${receipt.invoiceNo}`, txt);
                    toast.success(res === "shared" ? "تمت مشاركة الفاتورة" : "تم نسخ الفاتورة");
                  }}
                >
                  مشاركة
                </Button>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
      <PrintableReceipt data={receipt} />
      {scaleProduct && (
        <WeightScaleDialog
          product={scaleProduct}
          onClose={() => setScaleProduct(null)}
          onConfirm={(weightKg) => {
            const eff = getEffectiveProductPrice(scaleProduct);
            const sellable = {
              ...scaleProduct,
              price: eff.effectivePrice,
              originalPrice: eff.hasDiscount ? eff.originalPrice : undefined,
            };
            const batches = getProductBatchesLIFO(scaleProduct.id);
            if (batches.length > 0) {
              const currentQty = lines
                .filter((l) => l.productId === scaleProduct.id)
                .reduce((acc, l) => acc + l.quantity, 0);
              const nextQty = round2(currentQty + weightKg);
              const allocations = allocateFromBatchesLIFO(
                scaleProduct.id,
                nextQty,
                eff.effectivePrice,
                Number(scaleProduct.cost ?? 0),
              );
              const nextLines = applyBatchAllocationsToCart(lines, sellable, allocations);
              setLines(nextLines);
              setScaleProduct(null);
              return;
            }
            const r = addToCart(lines, sellable, weightKg);
            if (r.ok) {
              setLines(r.lines);
              setScaleProduct(null);
            } else {
              toast.error(`لا تتوفر كمية كافية في المخزون من "${scaleProduct.name}"`);
            }
          }}
        />
      )}
    </div>
  );
}
