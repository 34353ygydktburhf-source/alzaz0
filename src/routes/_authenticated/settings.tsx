import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import {
  DatabaseBackup,
  ExternalLink,
  Heart,
  MessageCircle,
  ShieldCheck,
  Code2,
  Download,
  ImagePlus,
  Percent,
  Printer,
  RotateCcw,
  ScanSearch,
  Settings2,
  Store,
  SwatchBook,
  Trash2,
  Upload,
  User,
} from "lucide-react";
import { lazy, Suspense, useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { toast } from "sonner";

import { Field } from "@/components/app/field";
import { CommissionTiersTab } from "@/components/settings/commission-tiers-tab";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { PageHeader } from "@/components/app/page-header";
import { Receipt } from "@/components/pos/receipt";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { currentStaffQuery } from "@/hooks/use-current-staff";
import { supabase } from "@/integrations/supabase/client";
import {
  applyLocalStoreSnapshot,
  collectLocalStoreSnapshot,
  isDesktopApp,
  saveExportedFile,
  syncSnapshotToDesktopDisk,
  triggerDesktopBackup,
  type DesktopBackupInfo,
} from "@/lib/desktop-bridge";
import { errorMessage } from "@/lib/catalog";
import {
  getLocalAccounts,
  getStoredMockUser,
  updateLocalAccountPassword,
  type LocalAccountPublic,
} from "@/lib/mock-auth";
import { storeSettingsQuery } from "@/lib/pos-data";
import {
  getLensSettings,
  LENS_ENTITY_LABELS,
  resetLensSettings,
  saveLensSettings,
  type LensHighlightColor,
  type LensInspectionDepth,
  type LivLensSettings,
} from "@/lib/ai/lens-settings";
import type { AiSemanticType } from "@/lib/ai/types";
import { APP_NAME, pageMeta } from "@/lib/seo";
import {
  DEFAULT_STORE_PROFILE,
  getStoreProfileSettings,
  saveStoreProfileSettings,
} from "@/lib/store-profile";
import { Skeleton } from "@/components/ui/skeleton";

const LazyDesignSystemPage = lazy(() =>
  import("@/routes/_authenticated/design-system").then((m) => ({ default: m.DesignSystemPage })),
);

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({
    meta: pageMeta("الإعدادات", "بيانات المحل، بانر الفاتورة، سلوك البيع، ومكتبة المكونات."),
  }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(storeSettingsQuery),
      context.queryClient.ensureQueryData(currentStaffQuery),
    ]),
  component: SettingsPage,
  errorComponent: ({ error }) => <SettingsErrorBox error={error} />,
});

function SettingsErrorBox({ error }: { error: unknown }) {
  const router = useRouter();
  return (
    <div role="alert" className="page-container">
      <div className="rounded-xl border border-destructive/30 bg-destructive-soft p-6 text-center space-y-3">
        <p className="text-sm font-bold text-destructive">{errorMessage(error)}</p>
        <Button variant="secondary" onClick={() => router.invalidate()}>
          إعادة المحاولة
        </Button>
      </div>
    </div>
  );
}

function SettingsPage() {
  const qc = useQueryClient();
  const { data: settings } = useSuspenseQuery(storeSettingsQuery);
  const { data: staff } = useSuspenseQuery(currentStaffQuery);
  const isAdmin = staff?.roles.includes("admin") ?? false;

  const [pct, setPct] = useState(String(settings.cashierMaxDiscountPercent));
  const [profile, setProfile] = useState(() => getStoreProfileSettings());
  const [lensCfg, setLensCfg] = useState<LivLensSettings>(() => getLensSettings());
  const [desktopBackupDir, setDesktopBackupDir] = useState<string>("");
  const [desktopBackups, setDesktopBackups] = useState<DesktopBackupInfo[]>([]);
  const [restoreTarget, setRestoreTarget] = useState<DesktopBackupInfo | null>(null);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DesktopBackupInfo | null>(null);
  const [deletingBackup, setDeletingBackup] = useState(false);
  const [isDraggingBackup, setIsDraggingBackup] = useState(false);
  const [localAccounts, setLocalAccounts] = useState<LocalAccountPublic[]>(() =>
    getLocalAccounts(),
  );
  const [newPasswords, setNewPasswords] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isDesktopApp() || !window.livDesktop) return;
    void window.livDesktop.getBackupDir().then(setDesktopBackupDir);
    void window.livDesktop.listBackups().then(setDesktopBackups);
  }, []);

  const updateLensCfg = (next: LivLensSettings, msg?: string) => {
    const saved = saveLensSettings(next);
    setLensCfg(saved);
    if (msg) toast.success(msg);
  };

  const saveDiscount = useMutation({
    mutationFn: async () => {
      const value = Number(pct);
      if (!Number.isFinite(value) || value < 0 || value > 100)
        throw new Error("أدخل نسبة بين 0 و 100");
      if (getStoredMockUser()) {
        localStorage.setItem(
          "liv:mock-store-settings",
          JSON.stringify({ cashierMaxDiscountPercent: value }),
        );
        return;
      }
      const { data, error } = await supabase
        .from("store_settings")
        .update({ cashier_max_discount_percent: value })
        .eq("id", true)
        .select("id");
      if (error) throw error;
      if (!data.length) throw new Error("ليست لديك صلاحية لهذا الإجراء");
    },
    onSuccess: () => {
      toast.success("تم حفظ حد خصم الكاشير");
      void qc.invalidateQueries({ queryKey: ["store-settings"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const handleSaveProfile = (e?: FormEvent) => {
    e?.preventDefault();
    if (!isAdmin) return;
    if (!profile.storeName.trim()) {
      toast.error("اسم المحل مطلوب");
      return;
    }
    const cleaned = {
      ...profile,
      storeName: profile.storeName.trim(),
      storePhone: profile.storePhone.trim(),
      storeAddress: profile.storeAddress.trim(),
      receiptFooter: profile.receiptFooter.trim(),
      taxPercent: Number(profile.taxPercent) || 0,
    };
    setProfile(cleaned);
    saveStoreProfileSettings(cleaned);
    toast.success("تم حفظ إعدادات المحل والفاتورة بنجاح");
  };

  const handleBannerUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 700 * 1024) {
      toast.error("حجم البانر كبير جداً (الحد الأقصى 700 كيلوبايت)");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setProfile((p) => ({ ...p, storeLogoDataUrl: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleExportBackup = async () => {
    const nowIso = new Date().toISOString();
    const fileName = `liv-backup-${nowIso.replace(/[:.]/g, "-")}-manual.json`;
    const snapshot = collectLocalStoreSnapshot();
    const payload = {
      app: "LIV Cashier",
      version: 1,
      reason: "manual",
      created_at: nowIso,
      exportedAt: nowIso,
      snapshot,
      storeProfile: getStoreProfileSettings(),
      rolePermissions: localStorage.getItem("liv:role-permissions-v1"),
      staffList: localStorage.getItem("liv:staff-directory-v1"),
    };
    const res = await saveExportedFile(
      fileName,
      JSON.stringify(payload, null, 2),
      "application/json",
      true,
    );
    if (res.mode === "desktop") {
      if (window.livDesktop) {
        const list = await window.livDesktop.listBackups();
        setDesktopBackups(list);
      }
      toast.success(`تم حفظ النسخة الكاملة وفتح المجلد: ${fileName}`, {
        description: res.filePath,
        action: {
          label: "فتح المجلد",
          onClick: () => void window.livDesktop?.openBackupDir?.(),
        },
      });
    } else {
      toast.success(`تم تنزيل النسخة الكاملة في مجلد التنزيلات: ${fileName}`);
    }
  };

  const processBackupFile = (file: File) => {
    if (!isAdmin) {
      toast.error("استعادة النسخة الاحتياطية متاحة لحساب المالك فقط");
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const raw = String(reader.result ?? "").replace(/^\uFEFF/, "");
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          toast.error("ملف النسخة الاحتياطية غير صالح");
          return;
        }

        const isFullSnapshot =
          parsed.snapshot && typeof parsed.snapshot === "object" && !Array.isArray(parsed.snapshot);
        const hasLegacyFields = Boolean(
          parsed.storeProfile || parsed.rolePermissions || parsed.staffList,
        );
        const rawSnapshotKeys = Object.keys(parsed).filter(
          (k) => (k.startsWith("liv:") || k.startsWith("liv_")) && typeof parsed[k] === "string",
        );

        if (isFullSnapshot) {
          if (isDesktopApp()) {
            await triggerDesktopBackup("manual");
          }
          const cleanSnap: Record<string, string> = {};
          for (const [k, v] of Object.entries(parsed.snapshot as Record<string, unknown>)) {
            if (typeof v === "string") cleanSnap[k] = v;
            else if (v !== null && v !== undefined) cleanSnap[k] = JSON.stringify(v);
          }
          applyLocalStoreSnapshot(cleanSnap);
          setProfile(getStoreProfileSettings());
          setLocalAccounts(getLocalAccounts());
          await syncSnapshotToDesktopDisk();
          void qc.invalidateQueries();
          toast.success("تمت استعادة النسخة الاحتياطية الكاملة بنجاح");
          return;
        }

        if (hasLegacyFields) {
          if (parsed.storeProfile && typeof parsed.storeProfile === "object") {
            saveStoreProfileSettings({
              ...DEFAULT_STORE_PROFILE,
              ...(parsed.storeProfile as Record<string, unknown>),
            });
            setProfile(getStoreProfileSettings());
          }
          if (typeof parsed.rolePermissions === "string") {
            localStorage.setItem("liv:role-permissions-v1", parsed.rolePermissions);
          } else if (parsed.rolePermissions && typeof parsed.rolePermissions === "object") {
            localStorage.setItem("liv:role-permissions-v1", JSON.stringify(parsed.rolePermissions));
          }
          if (typeof parsed.staffList === "string") {
            localStorage.setItem("liv:staff-directory-v1", parsed.staffList);
          } else if (parsed.staffList && typeof parsed.staffList === "object") {
            localStorage.setItem("liv:staff-directory-v1", JSON.stringify(parsed.staffList));
          }
          setLocalAccounts(getLocalAccounts());
          await syncSnapshotToDesktopDisk();
          void qc.invalidateQueries();
          toast.success("تمت استعادة إعدادات النسخة الاحتياطية بنجاح");
          return;
        }

        if (rawSnapshotKeys.length > 0) {
          if (isDesktopApp()) {
            await triggerDesktopBackup("manual");
          }
          const cleanSnap: Record<string, string> = {};
          for (const k of rawSnapshotKeys) {
            cleanSnap[k] = String(parsed[k]);
          }
          applyLocalStoreSnapshot(cleanSnap);
          setProfile(getStoreProfileSettings());
          setLocalAccounts(getLocalAccounts());
          await syncSnapshotToDesktopDisk();
          void qc.invalidateQueries();
          toast.success("تمت استعادة بيانات النسخة الاحتياطية بنجاح");
          return;
        }

        toast.error("ملف النسخة الاحتياطية غير مدعوم أو لا يحتوي على بيانات LIV Cashier");
      } catch {
        toast.error("تعذر قراءة ملف JSON — تأكد أنه ملف نسخة احتياطية صالح");
      }
    };
    reader.readAsText(file);
  };

  const handleImportBackup = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    processBackupFile(file);
  };

  const handleResetProfile = () => {
    if (!isAdmin) return;
    setProfile(DEFAULT_STORE_PROFILE);
    saveStoreProfileSettings(DEFAULT_STORE_PROFILE);
    toast.success("تمت استعادة إعدادات المحل الافتراضية");
  };

  return (
    <div className="page-container space-y-6">
      <PageHeader
        title="الإعدادات العامة"
        description="تحكم شامل في بيانات المحل، بانر الفاتورة، إعدادات نقطة البيع، النسخ الاحتياطي، ومكتبة المكونات."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="gap-1.5 px-3 py-1.5 text-xs font-bold">
              <Store className="size-3.5 text-primary" />
              <span>المنصة: {APP_NAME}</span>
            </Badge>
            {staff?.fullName && (
              <Badge variant="secondary" className="gap-1.5 px-3 py-1.5 text-xs font-bold">
                <User className="size-3.5 text-primary" />
                <span>المستخدم الحالي: {staff.fullName}</span>
              </Badge>
            )}
          </div>
        }
      />

      <Tabs defaultValue="store" className="space-y-6">
        <TabsList className="grid grid-cols-2 sm:flex sm:flex-wrap h-auto gap-1.5 p-1.5 bg-surface-subtle border border-border rounded-2xl w-full justify-start shadow-2xs">
          <TabsTrigger value="store" className="gap-1.5 text-xs font-bold py-2 px-3.5">
            <Store className="size-4" />
            <span>المحل وبانر الفاتورة</span>
          </TabsTrigger>
          <TabsTrigger value="pos" className="gap-1.5 text-xs font-bold py-2 px-3.5">
            <Settings2 className="size-4" />
            <span>البيع والطباعة والضرائب</span>
          </TabsTrigger>
          <TabsTrigger value="commissions" className="gap-1.5 text-xs font-bold py-2 px-3.5">
            <Percent className="size-3.5" />
            <span>العمولات والضرائب</span>
          </TabsTrigger>
          <TabsTrigger value="backup" className="gap-1.5 text-xs font-bold py-2 px-3.5">
            <DatabaseBackup className="size-4" />
            <span>النسخ الاحتياطي</span>
          </TabsTrigger>
          <TabsTrigger value="lens" className="gap-1.5 text-xs font-bold py-2 px-3.5">
            <ScanSearch className="size-4" />
            <span>عدسة LIV والذكاء</span>
          </TabsTrigger>
          <TabsTrigger value="developer" className="gap-1.5 text-xs font-bold py-2 px-3.5">
            <Code2 className="size-4" />
            <span>عن المطوّر</span>
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Store & Horizontal Receipt Banner */}
        <TabsContent value="store" className="m-0">
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Store className="size-5 text-primary" aria-hidden />
                  بيانات المحل وبانر الفاتورة العرضي
                </CardTitle>
                <CardDescription>
                  ارفع صورة بانر عرضية (مستطيلة) لتكون ترويسة الفاتورة المطبوعة، دون تغيير اسم موقع{" "}
                  {APP_NAME}.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form className="grid gap-4" onSubmit={handleSaveProfile}>
                  {/* Horizontal Banner Upload */}
                  <div className="rounded-xl border border-dashed border-border bg-surface-subtle/40 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-extrabold text-foreground">
                          بانر الفاتورة العرضي (مستطيل أفقي)
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          يفضل نسبة عرض إلى ارتفاع 3:1 (مثل 900×300 بكسل) ليملأ عرض الفاتورة
                          بالكامل.
                        </p>
                      </div>
                      {isAdmin && (
                        <div className="flex items-center gap-2">
                          <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-bold hover:bg-surface-subtle transition">
                            <ImagePlus className="size-3.5 text-primary" />
                            <span>{profile.storeLogoDataUrl ? "تغيير البانر" : "رفع بانر"}</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={handleBannerUpload}
                            />
                          </label>
                          {profile.storeLogoDataUrl && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setProfile((p) => ({ ...p, storeLogoDataUrl: "" }))}
                              className="text-destructive hover:text-destructive px-2"
                              title="حذف البانر"
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          )}
                        </div>
                      )}
                    </div>

                    {profile.storeLogoDataUrl ? (
                      <img
                        src={profile.storeLogoDataUrl}
                        alt="معاينة بانر الفاتورة"
                        className="w-full aspect-[3/1] max-h-28 rounded-lg border border-border bg-white object-cover"
                      />
                    ) : (
                      <div className="flex h-20 w-full items-center justify-center rounded-lg border border-border bg-surface text-xs text-muted-foreground gap-2">
                        <ImagePlus className="size-5 opacity-60" />
                        <span>لم يتم رفع بانر عرضي بعد</span>
                      </div>
                    )}

                    {profile.storeLogoDataUrl && (
                      <div className="flex items-center justify-between rounded-lg bg-surface px-3 py-2 border border-border/60">
                        <div>
                          <span className="text-xs font-bold text-foreground block">
                            إخفاء الاسم والهاتف النصي مع البانر
                          </span>
                          <span className="text-[10px] text-muted-foreground">
                            لتجنب التكرار إذا كان البانر يحتوي بالفعل على اسم المحل ورقم الهاتف
                          </span>
                        </div>
                        <Switch
                          checked={profile.hideTextWhenBanner !== false}
                          disabled={!isAdmin}
                          onCheckedChange={(v) =>
                            setProfile((p) => ({ ...p, hideTextWhenBanner: v }))
                          }
                        />
                      </div>
                    )}
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="اسم المحل / النشاط التجاري" required>
                      <Input
                        value={profile.storeName}
                        onChange={(e) => setProfile((p) => ({ ...p, storeName: e.target.value }))}
                        placeholder="مثال: ماركت الأمل"
                        disabled={!isAdmin}
                      />
                    </Field>
                    <Field label="رقم هاتف المحل">
                      <Input
                        dir="ltr"
                        inputMode="tel"
                        value={profile.storePhone}
                        onChange={(e) => setProfile((p) => ({ ...p, storePhone: e.target.value }))}
                        placeholder="01000000000"
                        disabled={!isAdmin}
                      />
                    </Field>
                  </div>

                  <Field label="عنوان المتجر">
                    <Input
                      value={profile.storeAddress}
                      onChange={(e) => setProfile((p) => ({ ...p, storeAddress: e.target.value }))}
                      placeholder="مثال: القاهرة — مدينة نصر"
                      disabled={!isAdmin}
                    />
                  </Field>

                  <Field label="رسالة تذييل الإيصال">
                    <Textarea
                      rows={2}
                      value={profile.receiptFooter}
                      onChange={(e) => setProfile((p) => ({ ...p, receiptFooter: e.target.value }))}
                      placeholder="شكراً لزيارتكم…"
                      disabled={!isAdmin}
                    />
                  </Field>

                  {isAdmin && (
                    <div className="flex items-center justify-between pt-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={handleResetProfile}
                        className="gap-1.5 text-xs"
                      >
                        <RotateCcw className="size-3.5" />
                        <span>استعادة الافتراضي</span>
                      </Button>
                      <Button type="submit">حفظ التغييرات</Button>
                    </div>
                  )}
                </form>
              </CardContent>
            </Card>

            <Card className="lg:sticky lg:top-20 overflow-hidden">
              <CardHeader className="border-b border-border/60 bg-surface-subtle/50 pb-3">
                <CardTitle className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-2">
                    <Printer className="size-4 text-primary" />
                    معاينة الإيصال الحراري
                  </span>
                  <span className="rounded-full border border-border bg-surface px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                    58mm · رول صغير · وضع نهاري
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="bg-surface-subtle/30 p-5">
                <div
                  style={{ colorScheme: "light" }}
                  className="mx-auto max-w-[235px] rounded-t-md border border-neutral-200 bg-white text-black p-2.5 shadow-lg ring-1 ring-black/5"
                >
                  <Receipt
                    profileOverride={profile}
                    data={{
                      invoiceNo: 1042,
                      createdAt: new Date().toISOString(),
                      cashierName: staff?.fullName ?? "أحمد محمد",
                      customerName: "عميل نقدي",
                      method: "instapay",
                      lines: [
                        {
                          productId: "1",
                          name: "قهوة تركي سادة 250جم",
                          unit: "علبة",
                          price: 120,
                          quantity: 2,
                          stock: 10,
                        },
                        {
                          productId: "2",
                          name: "مياه معدنية كبيرة",
                          unit: "زجاجة",
                          price: 15,
                          quantity: 3,
                          stock: 50,
                        },
                      ],
                      subtotal: 285,
                      discount: 15,
                      total: 270,
                      paid: 270,
                      change: 0,
                    }}
                  />
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Tab 2: POS Behavior, Print & Tax */}
        <TabsContent value="pos" className="m-0">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Percent className="size-5 text-primary" aria-hidden />
                  حد خصم الكاشير والضريبة
                </CardTitle>
                <CardDescription>
                  أقصى نسبة خصم يطبقها الكاشير على الفاتورة ونسبة الضريبة الافتراضية.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <form
                  className="flex flex-col gap-3 sm:flex-row sm:items-end"
                  onSubmit={(e) => {
                    e.preventDefault();
                    saveDiscount.mutate();
                  }}
                >
                  <Field label="حد خصم الكاشير %" className="sm:w-44">
                    <Input
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      value={pct}
                      onChange={(e) => setPct(e.target.value)}
                      disabled={!isAdmin}
                    />
                  </Field>
                  {isAdmin && (
                    <Button type="submit" loading={saveDiscount.isPending}>
                      حفظ النسبة
                    </Button>
                  )}
                </form>

                <div className="border-t border-border pt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
                  <Field label="نسبة الضريبة الافتراضية %" className="sm:w-44">
                    <Input
                      type="number"
                      min="0"
                      max="50"
                      step="0.5"
                      value={profile.taxPercent}
                      onChange={(e) =>
                        setProfile((p) => ({ ...p, taxPercent: Number(e.target.value) || 0 }))
                      }
                      disabled={!isAdmin}
                    />
                  </Field>
                  {isAdmin && (
                    <Button type="button" variant="secondary" onClick={() => handleSaveProfile()}>
                      حفظ الضريبة
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Settings2 className="size-5 text-primary" />
                  تفضيلات نقطة البيع والطباعة
                </CardTitle>
                <CardDescription>تحكم في سلوك الكاشير التلقائي أثناء البيع السريع.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between rounded-xl border border-border p-3.5">
                  <div>
                    <p className="text-sm font-bold text-foreground">
                      إظهار نافذة «تم البيع بنجاح» ومعاينة الإيصال
                    </p>
                    <p className="text-xs text-muted-foreground">
                      عطّل هذا الخيار لو مش محتاج طباعة — هيكتفي برسالة تأكيد سريعة بس
                    </p>
                  </div>
                  <Switch
                    checked={profile.showSaleCompletedDialog !== false}
                    disabled={!isAdmin}
                    onCheckedChange={(v) => {
                      const next = { ...profile, showSaleCompletedDialog: v };
                      setProfile(next);
                      saveStoreProfileSettings(next);
                      toast.success(
                        v
                          ? "تم تفعيل نافذة «تم البيع بنجاح» ومعاينة الإيصال"
                          : "تم إخفاء نافذة الطباعة — هيظهر إشعار تم البيع فقط",
                      );
                    }}
                  />
                </div>

                <div className="flex items-center justify-between rounded-xl border border-border p-3.5">
                  <div>
                    <p className="text-sm font-bold text-foreground">
                      طباعة الإيصال تلقائياً بعد إتمام البيع
                    </p>
                    <p className="text-xs text-muted-foreground">
                      فتح نافذة الطباعة فور تأكيد الدفع بدون خطوة إضافية
                    </p>
                  </div>
                  <Switch
                    checked={Boolean(profile.autoPrintReceipt)}
                    disabled={!isAdmin}
                    onCheckedChange={(v) => {
                      const next = { ...profile, autoPrintReceipt: v };
                      setProfile(next);
                      saveStoreProfileSettings(next);
                      toast.success("تم تحديث إعداد الطباعة التلقائية");
                    }}
                  />
                </div>

                <div className="flex items-center justify-between rounded-xl border border-border p-3.5">
                  <div>
                    <p className="text-sm font-bold text-foreground">
                      تفعيل صوت تنبيه مسح الباركود
                    </p>
                    <p className="text-xs text-muted-foreground">
                      إصدار نغمة تأكيد عند إضافة منتج عبر قارئ الباركود
                    </p>
                  </div>
                  <Switch
                    checked={profile.barcodeSound !== false}
                    disabled={!isAdmin}
                    onCheckedChange={(v) => {
                      const next = { ...profile, barcodeSound: v };
                      setProfile(next);
                      saveStoreProfileSettings(next);
                      toast.success("تم تحديث إعداد صوت الباركود");
                    }}
                  />
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Tab 3: Backup & Restore */}
        <TabsContent value="backup" className="m-0 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <DatabaseBackup className="size-5 text-primary" />
                النسخ الاحتياطي والاستعادة الشاملة
              </CardTitle>
              <CardDescription>
                تصدير واستيراد نسخة كاملة (المنتجات، الفواتير، العملاء، الموردين، الإعدادات،
                والصلاحيات) بصيغة JSON متوافقة بين جميع الأجهزة، مع دعم السحب والإفلات.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <Button type="button" onClick={handleExportBackup} className="gap-2">
                  <Download className="size-4" />
                  <span>تصدير ملف لنقله لجهاز آخر (JSON)</span>
                </Button>
                {isAdmin && (
                  <label className="cursor-pointer inline-flex items-center gap-2 rounded-lg border border-border bg-secondary px-4 py-2 text-sm font-semibold hover:bg-secondary/80 transition">
                    <Upload className="size-4" />
                    <span>اختيار ملف للاستعادة</span>
                    <input
                      type="file"
                      accept=".json,application/json"
                      className="hidden"
                      onChange={handleImportBackup}
                    />
                  </label>
                )}
              </div>

              {isAdmin ? (
                <label
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!isDraggingBackup) setIsDraggingBackup(true);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDraggingBackup(false);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDraggingBackup(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) processBackupFile(file);
                  }}
                  className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center cursor-pointer transition ${
                    isDraggingBackup
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-surface-subtle/40 hover:border-primary/50 hover:bg-surface-subtle/70 text-muted-foreground"
                  }`}
                >
                  <Upload className="size-6" />
                  <p className="text-xs font-bold text-foreground">
                    اسحب وأفلت ملف النسخة الاحتياطية (.json) هنا للاستعادة الفورية
                  </p>
                  <p className="text-[11px]">
                    يدعم ملفات النسخ الكامل من جهاز آخر (liv-backup-*.json) أو ملفات الإعدادات
                    القديمة
                  </p>
                  <input
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={handleImportBackup}
                  />
                </label>
              ) : (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
                  استعادة وحذف النسخ الاحتياطية متاح لحساب المالك فقط لحماية بيانات المحل.
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <DatabaseBackup className="size-5 text-emerald-600" />
                النسخ الاحتياطي التلقائي على القرص (مجلد النسخة الاحتياطية)
              </CardTitle>
              <CardDescription>
                عند العمل على تطبيق Windows، يتم حفظ نسخة كاملة تلقائياً داخل مجلد «النسخة
                الاحتياطية» عند إغلاق كل وردية وكل 30 دقيقة.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {isDesktopApp() && window.livDesktop ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface-subtle/50 p-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-foreground">
                        مسار مجلد «النسخة الاحتياطية» الحالي:
                      </p>
                      <p dir="ltr" className="truncate text-muted-foreground mt-0.5">
                        {desktopBackupDir || "…"}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          const res = await window.livDesktop?.openBackupDir?.();
                          if (!res?.ok) toast.error("تعذر فتح مجلد النسخ الاحتياطية");
                        }}
                      >
                        فتح المجلد
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          const dir = await window.livDesktop?.chooseBackupDir();
                          if (dir) {
                            setDesktopBackupDir(dir);
                            toast.success("تم تحديث مسار مجلد النسخة الاحتياطية");
                            const list = await window.livDesktop?.listBackups();
                            if (list) setDesktopBackups(list);
                          }
                        }}
                      >
                        تغيير المسار
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={async () => {
                          const res = await triggerDesktopBackup("manual");
                          if (res.ok) {
                            toast.success("تم حفظ نسخة كاملة على هذا الجهاز", {
                              description: res.filePath,
                              action: {
                                label: "فتح المجلد",
                                onClick: () => void window.livDesktop?.openBackupDir?.(),
                              },
                            });
                            const list = await window.livDesktop?.listBackups();
                            if (list) setDesktopBackups(list);
                          } else {
                            toast.error("تعذر حفظ النسخة الاحتياطية");
                          }
                        }}
                      >
                        حفظ نسخة على هذا الجهاز
                      </Button>
                    </div>
                  </div>

                  {desktopBackups.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-bold text-foreground">
                        آخر النسخ المحفوظة على القرص ({desktopBackups.length}):
                      </p>
                      <div className="max-h-60 overflow-y-auto space-y-1.5">
                        {desktopBackups.map((b) => (
                          <div
                            key={b.filePath}
                            className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p dir="ltr" className="truncate font-semibold">
                                {b.fileName}
                              </p>
                              <p className="text-[11px] text-muted-foreground">
                                {b.reason === "shift_close"
                                  ? "إغلاق وردية"
                                  : b.reason === "periodic"
                                    ? "حفظ دوري"
                                    : "يدوي"}{" "}
                                · {new Date(b.createdAt).toLocaleString("ar-EG")}
                              </p>
                            </div>
                            {isAdmin && (
                              <div className="flex items-center gap-1.5 shrink-0">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => setRestoreTarget(b)}
                                >
                                  استعادة
                                </Button>
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  className="size-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                                  title="حذف هذه النسخة الاحتياطية"
                                  onClick={() => setDeleteTarget(b)}
                                >
                                  <Trash2 className="size-3.5" />
                                </Button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  <ConfirmDialog
                    open={Boolean(restoreTarget)}
                    onOpenChange={(open) => {
                      if (!open && !restoringBackup) setRestoreTarget(null);
                    }}
                    title="تأكيد استعادة النسخة الاحتياطية؟"
                    description={
                      restoreTarget
                        ? `سيتم استبدال البيانات الحالية بالنسخة (${restoreTarget.fileName}). سيتم حفظ نسخة أمان من البيانات الحالية تلقائياً قبل الاستعادة.`
                        : undefined
                    }
                    confirmLabel="حفظ أمان واستعادة"
                    tone="danger"
                    loading={restoringBackup}
                    onConfirm={async () => {
                      if (!restoreTarget || !window.livDesktop) return;
                      setRestoringBackup(true);
                      try {
                        await triggerDesktopBackup("manual");
                        const snap = await window.livDesktop.restoreBackup(restoreTarget.filePath);
                        if (snap) {
                          applyLocalStoreSnapshot(snap);
                          void qc.invalidateQueries();
                          const list = await window.livDesktop.listBackups();
                          if (list) setDesktopBackups(list);
                          toast.success("تم حفظ نسخة أمان واستعادة النسخة الاحتياطية بنجاح");
                          setRestoreTarget(null);
                        } else {
                          toast.error("تعذر قراءة ملف النسخة الاحتياطية");
                        }
                      } finally {
                        setRestoringBackup(false);
                      }
                    }}
                  />
                  <ConfirmDialog
                    open={Boolean(deleteTarget)}
                    onOpenChange={(open) => {
                      if (!open && !deletingBackup) setDeleteTarget(null);
                    }}
                    title="حذف النسخة الاحتياطية؟"
                    description={
                      deleteTarget
                        ? `سيتم حذف الملف (${deleteTarget.fileName}) نهائياً من مجلد النسخ الاحتياطية ولا يمكن التراجع عن ذلك.`
                        : undefined
                    }
                    confirmLabel="حذف نهائي"
                    tone="danger"
                    loading={deletingBackup}
                    onConfirm={async () => {
                      if (!deleteTarget || !window.livDesktop?.deleteBackup) return;
                      setDeletingBackup(true);
                      try {
                        const ok = await window.livDesktop.deleteBackup(deleteTarget.filePath);
                        if (ok) {
                          const list = await window.livDesktop.listBackups();
                          setDesktopBackups(list);
                          toast.success("تم حذف النسخة الاحتياطية");
                          setDeleteTarget(null);
                        } else {
                          toast.error("تعذر حذف ملف النسخة الاحتياطية");
                        }
                      } finally {
                        setDeletingBackup(false);
                      }
                    }}
                  />
                </>
              ) : (
                <p className="text-xs text-muted-foreground">
                  هذه الميزة تتفعل تلقائياً عند تثبيت وتشغيل نسخة سطح المكتب على Windows؛ في المتصفح
                  يمكنك استخدام التصدير اليدوي أعلاه.
                </p>
              )}
            </CardContent>
          </Card>

          {isAdmin && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <User className="size-5 text-primary" />
                  إدارة كلمات المرور والحسابات المحلية
                </CardTitle>
                <CardDescription>
                  عدّل كلمة مرور حسابك أو أي حساب مسجل محلياً (مشفرة بالكامل على الجهاز).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {localAccounts.length === 0 ? (
                  <p className="text-xs text-muted-foreground">لا توجد حسابات محلية مسجلة بعد.</p>
                ) : (
                  localAccounts.map((acc) => (
                    <div
                      key={acc.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-foreground">{acc.fullName}</p>
                        <p dir="ltr" className="text-xs text-muted-foreground">
                          {acc.email} · {acc.role}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Input
                          type="password"
                          dir="ltr"
                          className="w-40 h-9 text-end"
                          placeholder="كلمة مرور جديدة"
                          value={newPasswords[acc.id] ?? ""}
                          onChange={(e) =>
                            setNewPasswords((prev) => ({ ...prev, [acc.id]: e.target.value }))
                          }
                        />
                        <Button
                          type="button"
                          size="sm"
                          onClick={async () => {
                            try {
                              await updateLocalAccountPassword(acc.id, newPasswords[acc.id] ?? "");
                              setNewPasswords((prev) => ({ ...prev, [acc.id]: "" }));
                              setLocalAccounts(getLocalAccounts());
                              toast.success(`تم تحديث كلمة مرور "${acc.fullName}" بنجاح`);
                            } catch (err) {
                              toast.error(
                                err instanceof Error ? err.message : "تعذر تحديث كلمة المرور",
                              );
                            }
                          }}
                        >
                          تحديث
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* Tab 4: LIV Lens & AI Settings */}
        <TabsContent value="lens" className="m-0">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <ScanSearch className="size-5 text-primary" />
                  سلوك عدسة LIV الذكية ومستوى التحليل
                </CardTitle>
                <CardDescription>
                  خصص عمق البيانات المعروضة، الخصوصية، والرسوم البيانية عند فحص العناصر بالعدسة.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <p className="text-xs font-bold text-foreground">
                    عمق التحليل (Inspection Depth)
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: "quick", label: "سريع (أرقام)" },
                        { id: "standard", label: "متوسط" },
                        { id: "deep", label: "تحليلي متقدم" },
                      ] as Array<{ id: LensInspectionDepth; label: string }>
                    ).map((opt) => (
                      <Button
                        key={opt.id}
                        type="button"
                        size="sm"
                        variant={lensCfg.inspectionDepth === opt.id ? "default" : "outline"}
                        onClick={() =>
                          updateLensCfg(
                            { ...lensCfg, inspectionDepth: opt.id },
                            "تم تحديث عمق تحليل العدسة",
                          )
                        }
                      >
                        {opt.label}
                      </Button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-bold text-foreground">لون إطار تحديد العدسة</p>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: "orange", label: "برتقالي LIV" },
                        { id: "blue", label: "أزرق" },
                        { id: "emerald", label: "أخضر" },
                      ] as Array<{ id: LensHighlightColor; label: string }>
                    ).map((c) => (
                      <Button
                        key={c.id}
                        type="button"
                        size="sm"
                        variant={lensCfg.highlightColor === c.id ? "default" : "outline"}
                        onClick={() =>
                          updateLensCfg({ ...lensCfg, highlightColor: c.id }, "تم تحديث لون العدسة")
                        }
                      >
                        {c.label}
                      </Button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-xl border border-border p-3.5">
                  <div>
                    <p className="text-sm font-bold text-foreground">
                      عرض الرسوم البيانية داخل ردود العدسة
                    </p>
                    <p className="text-xs text-muted-foreground">
                      تضمين شرائح الخصم وتوزيع القنوات كرسم بياني مصغر
                    </p>
                  </div>
                  <Switch
                    checked={lensCfg.showChartsInLens}
                    onCheckedChange={(v) =>
                      updateLensCfg({ ...lensCfg, showChartsInLens: v }, "تم تحديث عرض الرسوم")
                    }
                  />
                </div>

                <div className="flex items-center justify-between rounded-xl border border-border p-3.5">
                  <div>
                    <p className="text-sm font-bold text-foreground">
                      وضع الخصوصية (إخفاء التكلفة والهامش)
                    </p>
                    <p className="text-xs text-muted-foreground">
                      إخفاء سعر التكلفة وهامش الربح في العدسة عند وجود عملاء
                    </p>
                  </div>
                  <Switch
                    checked={lensCfg.privacyHideCost}
                    onCheckedChange={(v) =>
                      updateLensCfg({ ...lensCfg, privacyHideCost: v }, "تم تحديث وضع الخصوصية")
                    }
                  />
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => {
                    setLensCfg(resetLensSettings());
                    toast.success("تمت استعادة إعدادات العدسة الافتراضية");
                  }}
                >
                  <RotateCcw className="size-3.5" />
                  <span>استعادة الافتراضي</span>
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Settings2 className="size-5 text-primary" />
                  نطاق العناصر المستهدفة بالعدسة
                </CardTitle>
                <CardDescription>
                  تحكم في أنواع البيانات التي تلتقطها العدسة أثناء التمرير.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-2.5 sm:grid-cols-2">
                {(Object.keys(LENS_ENTITY_LABELS) as AiSemanticType[]).map((key) => (
                  <div
                    key={key}
                    className="flex items-center justify-between rounded-xl border border-border px-3 py-2.5"
                  >
                    <span className="text-xs font-bold text-foreground">
                      {LENS_ENTITY_LABELS[key]}
                    </span>
                    <Switch
                      checked={lensCfg.enabledEntities[key] !== false}
                      onCheckedChange={(v) =>
                        updateLensCfg({
                          ...lensCfg,
                          enabledEntities: { ...lensCfg.enabledEntities, [key]: v },
                        })
                      }
                    />
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Tab 5: Embedded Component Library */}
        <TabsContent value="library" className="m-0">
          <div className="rounded-2xl border border-border bg-surface overflow-hidden">
            <Suspense
              fallback={
                <div className="p-6">
                  <Skeleton className="h-64 w-full rounded-xl" />
                </div>
              }
            >
              <LazyDesignSystemPage />
            </Suspense>
          </div>
        </TabsContent>

        {/* Tab: Developer Profile & Copyright */}
        <TabsContent value="developer" className="m-0">
          <div className="mx-auto max-w-2xl overflow-hidden rounded-3xl border border-border bg-surface shadow-lg">
            {/* Sleek dark gradient cover */}
            <div className="relative h-32 bg-gradient-to-br from-slate-950 via-slate-900 to-red-950/90 px-6 pt-5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-bold text-white backdrop-blur-sm">
                  <ShieldCheck className="size-3.5 text-emerald-400" />
                  نسخة أصلية محمية بحقوق الملكية
                </span>
                <span dir="ltr" className="text-[11px] font-bold text-white/70">
                  {APP_NAME} v1.0.4
                </span>
              </div>
            </div>

            {/* Overlapping Circular Avatar & Identity */}
            <div className="px-6 pb-6">
              <div className="-mt-14 mb-4 flex flex-wrap items-end justify-between gap-4">
                <div className="relative size-28 shrink-0 overflow-hidden rounded-full border-4 border-surface bg-neutral-900 shadow-xl ring-2 ring-red-500/60">
                  <img
                    src="./developer-avatar.jpg"
                    alt="Abdullah Mustafa"
                    className="h-full w-full object-cover object-center"
                  />
                </div>
                <Badge className="mb-2 gap-1.5 bg-blue-600/15 text-blue-600 dark:text-blue-400 hover:bg-blue-600/20 px-3 py-1 text-xs font-bold">
                  <Code2 className="size-3.5" />
                  مطوّر النظام · ALORD Store
                </Badge>
              </div>

              <div className="space-y-1.5">
                <h2 className="text-2xl font-black tracking-tight text-foreground">
                  Abdullah Mustafa
                </h2>
                <p className="text-sm font-medium text-muted-foreground">
                  مصمم ومطوّر تطبيقات سطح المكتب ونقاط البيع الاحترافية — LIV Cashier
                </p>
              </div>

              {/* Social Links Grid */}
              <div className="mt-6 grid gap-2.5 sm:grid-cols-2">
                <a
                  href="https://wa.me/201063006506"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-center justify-between gap-3 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-sm font-bold text-emerald-700 dark:text-emerald-300 transition hover:bg-emerald-500/20"
                >
                  <span className="flex items-center gap-2.5">
                    <MessageCircle className="size-4.5" />
                    <span>واتساب (الدعم الفني)</span>
                  </span>
                  <ExternalLink className="size-3.5 opacity-60 transition group-hover:translate-x-[-2px] group-hover:opacity-100" />
                </a>

                <a
                  href="https://www.facebook.com/share/p/1U38UkuyTM/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-center justify-between gap-3 rounded-2xl border border-blue-500/25 bg-blue-500/10 px-4 py-3 text-sm font-bold text-blue-700 dark:text-blue-300 transition hover:bg-blue-500/20"
                >
                  <span className="flex items-center gap-2.5">
                    <Store className="size-4.5" />
                    <span>صفحة فيسبوك</span>
                  </span>
                  <ExternalLink className="size-3.5 opacity-60 transition group-hover:translate-x-[-2px] group-hover:opacity-100" />
                </a>

                <a
                  href="https://www.instagram.com/alord_store0?knvt=bnAzc2NyNXpleGN0"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-center justify-between gap-3 rounded-2xl border border-pink-500/25 bg-pink-500/10 px-4 py-3 text-sm font-bold text-pink-700 dark:text-pink-300 transition hover:bg-pink-500/20"
                >
                  <span className="flex items-center gap-2.5">
                    <User className="size-4.5" />
                    <span>إنستجرام (alord_store0)</span>
                  </span>
                  <ExternalLink className="size-3.5 opacity-60 transition group-hover:translate-x-[-2px] group-hover:opacity-100" />
                </a>

                <a
                  href="https://ipn.eg/S/abdullahmustafasaab/instapay/3rCqDi"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm font-bold text-amber-700 dark:text-amber-300 transition hover:bg-amber-500/20"
                >
                  <span className="flex items-center gap-2.5">
                    <Heart className="size-4.5" />
                    <span>دعم المطوّر (InstaPay)</span>
                  </span>
                  <ExternalLink className="size-3.5 opacity-60 transition group-hover:translate-x-[-2px] group-hover:opacity-100" />
                </a>
              </div>

              {/* Intellectual Property & Copyright Box */}
              <div className="mt-6 rounded-2xl border border-border bg-surface-subtle/60 p-4 text-xs leading-relaxed text-muted-foreground">
                <p className="mb-1 flex items-center gap-1.5 font-bold text-foreground">
                  <ShieldCheck className="size-4 text-emerald-500" />
                  حقوق الملكية الفكرية والاستخدام
                </p>
                <p>
                  جميع حقوق التصميم والبرمجة والعلامة التجارية والواجهة محفوظة © 2026 لصالح{" "}
                  <strong className="text-foreground">Abdullah Mustafa / ALORD Store</strong>. لا
                  يجوز نسخ أو تعديل أو إعادة توزيع التطبيق أو استخدامه تجارياً دون إذن مسبق من
                  المطوّر.
                </p>
              </div>
            </div>
          </div>
        </TabsContent>
        <TabsContent value="commissions" className="m-0">
          <CommissionTiersTab isAdmin={isAdmin} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
