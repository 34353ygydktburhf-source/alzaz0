import { createFileRoute } from "@tanstack/react-router";
import {
  BadgeCheck,
  Calendar,
  Camera,
  CreditCard,
  Crown,
  IdCard,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  ShieldCheck,
  ShoppingCart,
  Trash2,
  UserCheck,
  UserCog,
  Users,
  Wallet,
} from "lucide-react";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { toast } from "sonner";

import { Field } from "@/components/app/field";
import { PageHeader } from "@/components/app/page-header";
import { SearchField } from "@/components/app/search-field";
import { StatCard } from "@/components/app/stat-card";
import { WhatsAppIconButton } from "@/components/app/whatsapp-link";
import { WhatsAppReminderDialog } from "@/components/app/whatsapp-reminder-dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentStaff } from "@/hooks/use-current-staff";
import { formatNumber } from "@/lib/format";
import { isDesktopApp } from "@/lib/desktop-bridge";
import {
  createLocalStaffAccount,
  getLocalAccountByEmail,
  getLocalAccounts,
  getStoredMockUser,
  setLocalAccountActive,
  updateLocalAccountProfile,
} from "@/lib/mock-auth";
import { ROLE_LABELS, type AppRole } from "@/lib/navigation";
import { getStoredStaffList, saveStoredStaffList, type StaffMemberRecord } from "@/lib/permissions";
import {
  getStaffProfileExtra,
  readImageFileAsDataUrl,
  saveStaffProfileExtra,
  type StaffProfileExtra,
} from "@/lib/profiles-media";
import { pageMeta } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { RolesPage } from "@/routes/_authenticated/roles";

export const Route = createFileRoute("/_authenticated/employees")({
  head: () => ({
    meta: pageMeta("الموظفون والصلاحيات", "إدارة ملفات الموظفين والمالك وتخصيص الصلاحيات."),
  }),
  component: EmployeesPage,
});

const ROLE_ICONS: Record<AppRole, React.ComponentType<{ className?: string }>> = {
  admin: Crown,
  manager: UserCheck,
  cashier: ShoppingCart,
};

function loadStaffDirectory(): StaffMemberRecord[] {
  const staff = [...getStoredStaffList()];
  for (const account of getLocalAccounts()) {
    const index = staff.findIndex(
      (entry) =>
        entry.id === account.id || entry.email.trim().toLowerCase() === account.email.toLowerCase(),
    );
    const existing = index >= 0 ? staff[index] : undefined;
    const synced: StaffMemberRecord = {
      id: existing?.id ?? account.id,
      name: account.fullName,
      email: account.email,
      phone: existing?.phone ?? "",
      role: account.role,
      status: account.isActive ? "active" : "inactive",
      joinedDate: existing?.joinedDate ?? account.createdAt.slice(0, 10),
      hasLoginAccount: true,
    };
    if (index >= 0) staff[index] = synced;
    else staff.push(synced);
  }
  saveStoredStaffList(staff);
  return staff;
}

export function EmployeesPage() {
  const { data: currentStaff } = useCurrentStaff();
  const localAuthEnabled = isDesktopApp() || Boolean(getStoredMockUser());
  const isOwner = currentStaff?.roles.includes("admin") ?? false;

  const [staffList, setStaffList] = useState<StaffMemberRecord[]>(() => loadStaffDirectory());
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | AppRole>("all");
  const [viewing, setViewing] = useState<StaffMemberRecord | null>(null);
  const [editing, setEditing] = useState<StaffMemberRecord | "new" | null>(null);

  const persist = (next: StaffMemberRecord[]) => {
    setStaffList(next);
    saveStoredStaffList(next);
  };

  const filtered = staffList.filter((s) => {
    const q = search.trim().toLowerCase();
    const matchesQ =
      !q ||
      s.name.toLowerCase().includes(q) ||
      s.email.toLowerCase().includes(q) ||
      s.phone.includes(q);
    const matchesRole = roleFilter === "all" || s.role === roleFilter;
    return matchesQ && matchesRole;
  });

  const activeCount = staffList.filter((s) => s.status === "active").length;
  const cashierCount = staffList.filter((s) => s.role === "cashier").length;
  const managerCount = staffList.filter((s) => s.role === "manager").length;

  const handleToggleStatus = async (item: StaffMemberRecord) => {
    if (
      item.id === currentStaff?.id ||
      item.email.toLowerCase() === currentStaff?.email.toLowerCase() ||
      item.role === "admin"
    ) {
      toast.error("لا يمكن إيقاف حساب المالك أو الحساب النشط حالياً");
      return;
    }
    const nextStatus = item.status === "active" ? "inactive" : "active";
    try {
      const linkedAccount = localAuthEnabled ? getLocalAccountByEmail(item.email) : null;
      if (linkedAccount) await setLocalAccountActive(linkedAccount.id, nextStatus === "active");
      persist(staffList.map((s) => (s.id === item.id ? { ...s, status: nextStatus } : s)));
      toast.success(
        nextStatus === "active" ? `تم تفعيل حساب ${item.name}` : `تم إيقاف حساب ${item.name}`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر تحديث حالة حساب الموظف.");
    }
  };

  const handleDelete = async (item: StaffMemberRecord) => {
    if (item.role === "admin" || item.email.toLowerCase() === currentStaff?.email.toLowerCase()) {
      toast.error("لا يمكن حذف حساب المالك أو الحساب النشط حالياً");
      return;
    }
    try {
      const linkedAccount = localAuthEnabled ? getLocalAccountByEmail(item.email) : null;
      if (linkedAccount) {
        await setLocalAccountActive(linkedAccount.id, false);
        persist(staffList.map((s) => (s.id === item.id ? { ...s, status: "inactive" } : s)));
        toast.success(`تم إيقاف حساب ${item.name} مع الاحتفاظ بسجلاته السابقة`);
      } else {
        persist(staffList.filter((s) => s.id !== item.id));
        toast.success(`تم حذف ملف الموظف ${item.name}`);
      }
      if (viewing?.id === item.id) setViewing(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر إيقاف حساب الموظف.");
    }
  };

  return (
    <div className="page-container space-y-5">
      <PageHeader
        title="الموظفون والصلاحيات"
        description="إدارة كاملة لملفات المالك والمديرين والكاشيرية مع بطاقات الهوية وتخصيص الصلاحيات."
        actions={
          isOwner && (
            <Button onClick={() => setEditing("new")} className="gap-1.5 font-bold">
              <Plus className="size-4" />
              <span>إضافة موظف جديد</span>
            </Button>
          )
        }
      />

      <Tabs defaultValue="staff" className="space-y-5">
        <TabsList className="grid w-full max-w-md grid-cols-2">
          <TabsTrigger value="staff" className="gap-1.5 text-xs font-bold">
            <Users className="size-4" />
            <span>الموظفون وملفاتهم ({staffList.length})</span>
          </TabsTrigger>
          <TabsTrigger value="roles" className="gap-1.5 text-xs font-bold">
            <ShieldCheck className="size-4" />
            <span>مصفوفة الصلاحيات</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="staff" className="m-0 space-y-5">
          {/* KPIs */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="إجمالي الفريق"
              value={<span className="num">{formatNumber(staffList.length)}</span>}
              icon={Users}
            />
            <StatCard
              label="حسابات نشطة"
              value={<span className="num">{formatNumber(activeCount)}</span>}
              icon={UserCheck}
              tone="success"
            />
            <StatCard
              label="المشرفون"
              value={<span className="num">{formatNumber(managerCount)}</span>}
              icon={ShieldCheck}
              tone="info"
            />
            <StatCard
              label="الكاشيرية"
              value={<span className="num">{formatNumber(cashierCount)}</span>}
              icon={ShoppingCart}
              tone="warning"
            />
          </div>

          <Card className="p-4 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <SearchField
                value={search}
                onValueChange={setSearch}
                placeholder="ابحث بالاسم، البريد، أو الهاتف…"
                className="sm:max-w-sm"
              />
              <Select
                value={roleFilter}
                onValueChange={(v) => setRoleFilter(v as typeof roleFilter)}
              >
                <SelectTrigger className="sm:w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">كل الأدوار</SelectItem>
                  <SelectItem value="admin">المالك</SelectItem>
                  <SelectItem value="manager">المشرف</SelectItem>
                  <SelectItem value="cashier">الكاشير</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>الموظف</TableHead>
                  <TableHead>الدور الوظيفي</TableHead>
                  <TableHead>التواصل</TableHead>
                  <TableHead>الحالة</TableHead>
                  <TableHead className="text-end">الإجراءات</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((item) => {
                  const RoleIcon = ROLE_ICONS[item.role];
                  const isCurrent =
                    item.email === currentStaff?.email || item.id === currentStaff?.id;
                  const extra = getStaffProfileExtra(item.id);
                  return (
                    <TableRow
                      key={item.id}
                      onClick={() => setViewing(item)}
                      className={cn("cursor-pointer", item.status === "inactive" && "opacity-60")}
                    >
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <Avatar className="size-10 border border-border shrink-0">
                            {extra.avatarDataUrl && (
                              <AvatarImage
                                src={extra.avatarDataUrl}
                                alt={item.name}
                                className="object-cover"
                              />
                            )}
                            <AvatarFallback className="bg-primary/10 text-primary font-bold">
                              {item.name.slice(0, 2)}
                            </AvatarFallback>
                          </Avatar>
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-foreground">{item.name}</span>
                              {isCurrent && (
                                <Badge variant="primary" className="text-[10px] px-1.5 py-0">
                                  أنت
                                </Badge>
                              )}
                            </div>
                            <span className="text-xs text-muted-foreground num block" dir="ltr">
                              {item.email}
                            </span>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            item.role === "admin"
                              ? "warning"
                              : item.role === "manager"
                                ? "primary"
                                : "success"
                          }
                          className="gap-1 font-bold"
                        >
                          <RoleIcon className="size-3" />
                          <span>{ROLE_LABELS[item.role]}</span>
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div
                          className="flex items-center gap-1.5 text-xs text-muted-foreground num"
                          dir="ltr"
                        >
                          <span>{item.phone || "—"}</span>
                          <WhatsAppIconButton phone={item.phone} size="xs" />
                        </div>
                      </TableCell>
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={item.hasLoginAccount === true && item.status === "active"}
                            disabled={!isOwner || item.role === "admin" || item.hasLoginAccount !== true}
                            onCheckedChange={() => void handleToggleStatus(item)}
                          />
                          <span className="text-xs font-semibold">
                            {!item.hasLoginAccount
                              ? "لا يوجد حساب دخول"
                              : item.status === "active"
                                ? "نشط"
                                : "موقوف"}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-end" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setViewing(item)}
                            className="h-8 px-2 text-xs gap-1 text-primary"
                          >
                            <IdCard className="size-3.5" />
                            <span>البروفايل</span>
                          </Button>
                          {isOwner && (
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              onClick={() => setEditing(item)}
                              title="تعديل البيانات"
                            >
                              <Pencil className="size-3.5" />
                            </Button>
                          )}
                          {isOwner && item.role !== "admin" && (
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              onClick={() => void handleDelete(item)}
                              className="text-destructive hover:text-destructive"
                              title="حذف الموظف"
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        <TabsContent value="roles" className="m-0">
          <RolesPage embedded />
        </TabsContent>
      </Tabs>

      {/* Staff Profile / ID Card Modal */}
      {viewing && (
        <StaffProfileDialog
          staff={viewing}
          isOwner={isOwner}
          isCurrent={viewing.email === currentStaff?.email || viewing.id === currentStaff?.id}
          onEdit={() => {
            setEditing(viewing);
            setViewing(null);
          }}
          onClose={() => setViewing(null)}
        />
      )}

      {/* Add / Edit Staff Modal */}
      {editing && (
        <StaffDialog
          member={editing === "new" ? null : editing}
          requiresLoginAccount={localAuthEnabled && (editing === "new" || editing.role !== "admin")}
          hasLoginAccount={editing !== "new" && Boolean(getLocalAccountByEmail(editing.email))}
          onSave={async (saved, extra, password) => {
            const previous = editing === "new" ? null : editing;
            let finalRecord = saved;
            try {
              if (localAuthEnabled && saved.role !== "admin") {
                const linkedAccount = previous ? getLocalAccountByEmail(previous.email) : null;
                const account = linkedAccount
                  ? await updateLocalAccountProfile(linkedAccount.id, {
                      fullName: saved.name,
                      email: saved.email,
                      role: saved.role,
                    })
                  : await createLocalStaffAccount({
                      fullName: saved.name,
                      email: saved.email,
                      password,
                      role: saved.role,
                    });
                finalRecord = {
                  ...saved,
                  id: account.id,
                  status: account.isActive ? "active" : "inactive",
                  hasLoginAccount: true,
                };
              } else if (localAuthEnabled && previous && previous.role === "admin") {
                const linkedAccount = getLocalAccountByEmail(previous.email);
                if (linkedAccount) {
                  const account = await updateLocalAccountProfile(linkedAccount.id, {
                    fullName: saved.name,
                    email: saved.email,
                    role: "admin",
                  });
                  finalRecord = {
                    ...saved,
                    id: account.id,
                    status: account.isActive ? "active" : "inactive",
                    hasLoginAccount: true,
                  };
                }
              }

              saveStaffProfileExtra(finalRecord.id, extra);
              if (previous === null) {
                persist([finalRecord, ...staffList]);
                toast.success(
                  localAuthEnabled
                    ? `تم إنشاء ملف الموظف وحساب دخوله: ${finalRecord.name}`
                    : `تم حفظ ملف الموظف ${finalRecord.name}. إنشاء حساب دخول متاح من نسخة Windows المحلية.`,
                );
              } else {
                persist(staffList.map((s) => (s.id === previous.id ? finalRecord : s)));
                toast.success(`تم تحديث بيانات ${finalRecord.name}`);
              }
              setEditing(null);
            } catch (error) {
              toast.error(error instanceof Error ? error.message : "تعذر حفظ بيانات الموظف وحساب دخوله.");
            }
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function StaffProfileDialog({
  staff,
  isOwner,
  isCurrent,
  onEdit,
  onClose,
}: {
  staff: StaffMemberRecord;
  isOwner: boolean;
  isCurrent: boolean;
  onEdit: () => void;
  onClose: () => void;
}) {
  const extra = getStaffProfileExtra(staff.id);
  const RoleIcon = ROLE_ICONS[staff.role];
  const [remindOpen, setRemindOpen] = useState(false);
  const isBelowManager = staff.role !== "admin" && staff.role !== "manager";

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90dvh] flex flex-col overflow-hidden p-0">
        {/* ID Card Header Banner */}
        <div className="bg-gradient-to-l from-primary/15 via-primary-soft/20 to-surface border-b border-border px-6 py-5">
          <div className="flex items-center gap-4">
            <Avatar className="size-20 border-2 border-primary/30 shadow-sm shrink-0">
              {extra.avatarDataUrl && (
                <AvatarImage src={extra.avatarDataUrl} alt={staff.name} className="object-cover" />
              )}
              <AvatarFallback className="bg-primary/15 text-primary text-xl font-black">
                {staff.name.slice(0, 2)}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <DialogTitle className="text-lg font-black">{staff.name}</DialogTitle>
                {isCurrent && (
                  <Badge variant="primary" className="text-[10px]">
                    الحساب النشط
                  </Badge>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant={
                    staff.role === "admin"
                      ? "warning"
                      : staff.role === "manager"
                        ? "primary"
                        : "success"
                  }
                  className="gap-1 font-bold"
                >
                  <RoleIcon className="size-3" />
                  <span>{ROLE_LABELS[staff.role]}</span>
                </Badge>
                <Badge
                  variant={
                    !staff.hasLoginAccount
                      ? "outline"
                      : staff.status === "active"
                        ? "success"
                        : "neutral"
                  }
                  className="gap-1"
                >
                  <BadgeCheck className="size-3" />
                  <span>
                    {!staff.hasLoginAccount
                      ? "لا يوجد حساب دخول"
                      : staff.status === "active"
                        ? "حساب نشط"
                        : "موقوف"}
                  </span>
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground num" dir="ltr">
                {staff.email}
              </p>
            </div>
          </div>
        </div>

        {/* Body Details */}
        <div className="flex-1 overflow-y-auto scrollbar-thin p-6 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 text-xs">
            <div className="rounded-xl border border-border bg-surface-subtle/40 p-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Phone className="size-4 text-primary shrink-0" />
                <div>
                  <span className="text-muted-foreground block text-[10px]">رقم الهاتف</span>
                  <span className="font-bold num" dir="ltr">
                    {staff.phone || "غير مسجل"}
                  </span>
                </div>
              </div>
              <WhatsAppIconButton phone={staff.phone} size="xs" />
            </div>

            <div className="rounded-xl border border-border bg-surface-subtle/40 p-3 flex items-center gap-2">
              <CreditCard className="size-4 text-primary shrink-0" />
              <div>
                <span className="text-muted-foreground block text-[10px]">
                  الرقم القومي / الهوية
                </span>
                <span className="font-bold num" dir="ltr">
                  {extra.nationalId || "غير مسجل"}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-surface-subtle/40 p-3 flex items-center gap-2">
              <Calendar className="size-4 text-primary shrink-0" />
              <div>
                <span className="text-muted-foreground block text-[10px]">تاريخ التعيين</span>
                <span className="font-bold num">{extra.hireDate || "غير محدد"}</span>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-surface-subtle/40 p-3 flex items-center gap-2">
              <Wallet className="size-4 text-primary shrink-0" />
              <div>
                <span className="text-muted-foreground block text-[10px]">الراتب الشهري</span>
                <span className="font-bold num">
                  {extra.salary ? `${extra.salary} ج.م` : "غير محدد"}
                </span>
              </div>
            </div>
          </div>

          {extra.address && (
            <div className="rounded-xl border border-border bg-surface-subtle/40 p-3 text-xs flex items-start gap-2">
              <MapPin className="size-4 text-primary shrink-0 mt-0.5" />
              <div>
                <span className="text-muted-foreground block text-[10px]">العنوان</span>
                <span className="font-semibold text-foreground">{extra.address}</span>
              </div>
            </div>
          )}

          {extra.notes && (
            <div className="rounded-xl border border-border p-3 text-xs text-muted-foreground">
              <span className="font-bold text-foreground block mb-1">ملاحظات إدارية:</span>
              {extra.notes}
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-border bg-surface-subtle/30 px-6 py-3 gap-2">
          {isBelowManager && (
            <Button
              variant="secondary"
              onClick={() => setRemindOpen(true)}
              className="gap-1.5 text-emerald-700 dark:text-emerald-300"
            >
              <Phone className="size-4" />
              <span>إرسال تذكير واتساب</span>
            </Button>
          )}
          {isOwner && (
            <Button onClick={onEdit} className="gap-1.5">
              <Pencil className="size-4" />
              <span>تعديل البروفايل</span>
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
      <WhatsAppReminderDialog
        open={remindOpen}
        onOpenChange={setRemindOpen}
        recipientName={staff.name}
        phone={staff.phone}
        title="تذكير الموظف عبر واتساب"
        templates={[
          {
            label: "تذكير بموعد الراتب",
            body: `مرحباً ${staff.name}، نود تذكيرك بأن موعد استلام الراتب الشهري جاهز ويمكنك مراجعة الإدارة للاستلام. شكراً لمجهودك!`,
          },
          {
            label: "تنبيه دوام / وردية",
            body: `مرحباً ${staff.name}، تذكير بموعد الوردية القادمة في المتجر. يرجى الحضور قبل الموعد بـ 10 دقائق.`,
          },
        ]}
      />
    </Dialog>
  );
}

function StaffDialog({
  member,
  requiresLoginAccount,
  hasLoginAccount,
  onSave,
  onClose,
}: {
  member: StaffMemberRecord | null;
  requiresLoginAccount: boolean;
  hasLoginAccount: boolean;
  onSave: (record: StaffMemberRecord, extra: StaffProfileExtra, password: string) => void | Promise<void>;
  onClose: () => void;
}) {
  const initialExtra = member ? getStaffProfileExtra(member.id) : {};
  const [name, setName] = useState(member?.name ?? "");
  const [email, setEmail] = useState(member?.email ?? "");
  const [phone, setPhone] = useState(member?.phone ?? "");
  const [role, setRole] = useState<AppRole>(member?.role ?? "cashier");
  const [password, setPassword] = useState("");
  const [extra, setExtra] = useState<StaffProfileExtra>(initialExtra);

  const handleAvatarChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readImageFileAsDataUrl(file, 600);
      setExtra((prev) => ({ ...prev, avatarDataUrl: dataUrl }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "تعذر تحميل الصورة");
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("اسم الموظف مطلوب");
      return;
    }
    if (!email.trim()) {
      toast.error("البريد الإلكتروني أو اسم المستخدم مطلوب.");
      return;
    }
    if (requiresLoginAccount && !hasLoginAccount && role !== "admin" && password.length < 8) {
      toast.error("كلمة مرور حساب الموظف يجب ألا تقل عن 8 أحرف.");
      return;
    }
    onSave(
      {
        id: member?.id ?? `staff-${Date.now()}`,
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        role: member?.role === "admin" ? "admin" : role,
        status: member?.status ?? "active",
        joinedDate: member?.joinedDate ?? new Date().toISOString().slice(0, 10),
        hasLoginAccount: member?.hasLoginAccount ?? false,
      },
      extra,
      password,
    );
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl max-h-[90dvh] flex flex-col overflow-hidden p-0">
        <DialogHeader className="px-6 pt-5 pb-3 border-b border-border/50 shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <UserCog className="size-5 text-primary" />
            <span>{member ? `تعديل ملف: ${member.name}` : "إضافة موظف جديد"}</span>
          </DialogTitle>
          <DialogDescription>
            أدخل البيانات الشخصية والوظيفية وارفع صورة البروفايل.
          </DialogDescription>
        </DialogHeader>

        <form
          id="staff-form"
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto scrollbar-thin px-6 py-4 space-y-4"
        >
          {/* Avatar Upload */}
          <div className="flex items-center gap-4 rounded-xl border border-dashed border-border bg-surface-subtle/40 p-3">
            <Avatar className="size-16 border border-border shrink-0">
              {extra.avatarDataUrl && (
                <AvatarImage
                  src={extra.avatarDataUrl}
                  alt={name || "صورة"}
                  className="object-cover"
                />
              )}
              <AvatarFallback className="bg-primary/10 text-primary font-bold">
                {(name || "م").slice(0, 2)}
              </AvatarFallback>
            </Avatar>
            <div className="flex-1">
              <p className="text-xs font-bold text-foreground">صورة البروفايل / الكارنيه</p>
              <p className="text-[11px] text-muted-foreground">تظهر في ملف الموظف وقائمة الفريق</p>
            </div>
            <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-bold hover:bg-surface-subtle transition">
              <Camera className="size-3.5 text-primary" />
              <span>{extra.avatarDataUrl ? "تغيير" : "رفع صورة"}</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleAvatarChange}
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="الاسم الكامل">
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="مثال: أحمد محمود"
                autoFocus
                required
              />
            </Field>
            <Field label="الدور الوظيفي">
              <Select
                value={role}
                disabled={member?.role === "admin"}
                onValueChange={(v) => setRole(v as AppRole)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {member?.role === "admin" && <SelectItem value="admin">المالك</SelectItem>}
                  <SelectItem value="manager">المشرف (Manager)</SelectItem>
                  <SelectItem value="cashier">الكاشير (Cashier)</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="رقم الهاتف">
              <Input
                dir="ltr"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="01012345678"
              />
            </Field>
            <Field label="البريد الإلكتروني أو اسم المستخدم">
              <Input
                dir="ltr"
                type="text"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="staff@store.com"
                required
              />
            </Field>
            {requiresLoginAccount && !hasLoginAccount && role !== "admin" && (
              <Field label="كلمة مرور حساب الدخول">
                <Input
                  type="password"
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="8 أحرف على الأقل"
                  minLength={8}
                  required
                />
              </Field>
            )}
            <Field label="الرقم القومي / الهوية">
              <Input
                dir="ltr"
                value={extra.nationalId ?? ""}
                onChange={(e) => setExtra((p) => ({ ...p, nationalId: e.target.value }))}
                placeholder="اختياري"
              />
            </Field>
            <Field label="الراتب الشهري (ج.م)">
              <Input
                type="number"
                min="0"
                value={extra.salary ?? ""}
                onChange={(e) => setExtra((p) => ({ ...p, salary: e.target.value }))}
                placeholder="اختياري"
              />
            </Field>
            <Field label="تاريخ التعيين">
              <Input
                type="date"
                value={extra.hireDate ?? ""}
                onChange={(e) => setExtra((p) => ({ ...p, hireDate: e.target.value }))}
              />
            </Field>
            <Field label="العنوان">
              <Input
                value={extra.address ?? ""}
                onChange={(e) => setExtra((p) => ({ ...p, address: e.target.value }))}
                placeholder="اختياري"
              />
            </Field>
            <Field label="ملاحظات إدارية" className="sm:col-span-2">
              <Textarea
                rows={2}
                value={extra.notes ?? ""}
                onChange={(e) => setExtra((p) => ({ ...p, notes: e.target.value }))}
                placeholder="أي ملاحظات تخص الموظف..."
              />
            </Field>
          </div>
        </form>

        <DialogFooter className="px-6 py-3 border-t border-border/50 bg-surface-subtle/30 shrink-0">
          <Button type="button" variant="secondary" onClick={onClose}>
            إلغاء
          </Button>
          <Button type="submit" form="staff-form">
            {member ? "حفظ التعديلات" : "إضافة الموظف"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
