import { PRESET_PROFILES } from "@/lib/mock-auth";
import type { AppRole } from "@/lib/navigation";

export type PermissionKey =
  | "pos"
  | "shifts"
  | "returns"
  | "unlimited_discount"
  | "all_invoices"
  | "manage_products"
  | "manage_inventory"
  | "manage_suppliers"
  | "manage_expenses"
  | "view_reports"
  | "manage_employees"
  | "manage_roles"
  | "manage_settings";

export interface PermissionDef {
  key: PermissionKey;
  section: string;
  name: string;
  description: string;
  defaultManager: boolean;
  defaultCashier: boolean;
}

export const PERMISSION_DEFINITIONS: PermissionDef[] = [
  {
    key: "pos",
    section: "المبيعات والـ POS",
    name: "استخدام نقطة البيع (POS)",
    description: "إجراء عمليات البيع السريع وإصدار الإيصالات",
    defaultManager: true,
    defaultCashier: true,
  },
  {
    key: "shifts",
    section: "المبيعات والـ POS",
    name: "فتح وإغلاق الورديات",
    description: "استلام وتسليم الخزينة وعد النقدية",
    defaultManager: true,
    defaultCashier: true,
  },
  {
    key: "returns",
    section: "المبيعات والـ POS",
    name: "إصدار المرتجعات والاستبدال",
    description: "رد المنتجات واستبدالها واسترجاع المبالغ",
    defaultManager: true,
    defaultCashier: true,
  },
  {
    key: "unlimited_discount",
    section: "المبيعات والـ POS",
    name: "خصم بدون حد أقصى",
    description: "منح خصم استثنائي يتجاوز النسبة المقررة للكاشير",
    defaultManager: true,
    defaultCashier: false,
  },
  {
    key: "all_invoices",
    section: "المبيعات والـ POS",
    name: "عرض كل فواتير الموظفين",
    description: "الاطلاع على فواتير كافة موظفي المتجر",
    defaultManager: true,
    defaultCashier: false,
  },

  {
    key: "manage_products",
    section: "المخزون والمنتجات",
    name: "إدارة المنتجات والأصناف",
    description: "إضافة وتعديل وإيقاف المنتجات والتسعير",
    defaultManager: true,
    defaultCashier: false,
  },
  {
    key: "manage_inventory",
    section: "المخزون والمنتجات",
    name: "تسوية المخزون والجرد",
    description: "تسجيل التوريد والصرف والجرد وطباعة النواقص",
    defaultManager: true,
    defaultCashier: false,
  },
  {
    key: "manage_suppliers",
    section: "المخزون والمنتجات",
    name: "إدارة الموردين والمشتريات",
    description: "تسجيل الموردين وفواتير الشراء ومستحقاتهم",
    defaultManager: true,
    defaultCashier: false,
  },

  {
    key: "manage_expenses",
    section: "المالية والتقارير",
    name: "إدارة المصروفات والصندوق",
    description: "تسجيل المصروفات النثرية وسحب وإيداع النقدية",
    defaultManager: true,
    defaultCashier: false,
  },
  {
    key: "view_reports",
    section: "المالية والتقارير",
    name: "التقارير المالية وحساب الأرباح",
    description: "عرض صافي الأرباح وهوامش الربح والمبيعات الشاملة",
    defaultManager: true,
    defaultCashier: false,
  },

  {
    key: "manage_employees",
    section: "إدارة النظام",
    name: "إدارة الموظفين والحسابات",
    description: "إضافة موظفين وتعديل بياناتهم وتعيين أدوارهم",
    defaultManager: false,
    defaultCashier: false,
  },
  {
    key: "manage_roles",
    section: "إدارة النظام",
    name: "الأدوار والصلاحيات",
    description: "تخصيص وتعديل مصفوفة الصلاحيات",
    defaultManager: false,
    defaultCashier: false,
  },
  {
    key: "manage_settings",
    section: "إدارة النظام",
    name: "إعدادات المتجر العامة",
    description: "تعديل بيانات المتجر، الضرائب، وسقف خصم الكاشير",
    defaultManager: false,
    defaultCashier: false,
  },
];

export type RolePermissionMap = Record<"manager" | "cashier", Record<PermissionKey, boolean>>;

const PERM_STORAGE_KEY = "liv:role-permissions-v1";
let cachedPerms: RolePermissionMap | null = null;

export function defaultRolePermissions(): RolePermissionMap {
  const manager = {} as Record<PermissionKey, boolean>;
  const cashier = {} as Record<PermissionKey, boolean>;
  for (const p of PERMISSION_DEFINITIONS) {
    manager[p.key] = p.defaultManager;
    cashier[p.key] = p.defaultCashier;
  }
  return { manager, cashier };
}

export function getRolePermissions(): RolePermissionMap {
  if (typeof window === "undefined") return defaultRolePermissions();
  if (cachedPerms) return cachedPerms;
  try {
    const raw = localStorage.getItem(PERM_STORAGE_KEY);
    if (!raw) {
      cachedPerms = defaultRolePermissions();
      return cachedPerms;
    }
    const parsed = JSON.parse(raw) as Partial<RolePermissionMap>;
    const def = defaultRolePermissions();
    cachedPerms = {
      manager: { ...def.manager, ...(parsed.manager ?? {}) },
      cashier: { ...def.cashier, ...(parsed.cashier ?? {}) },
    };
    return cachedPerms;
  } catch {
    return defaultRolePermissions();
  }
}

export function saveRolePermissions(map: RolePermissionMap): void {
  if (typeof window === "undefined") return;
  cachedPerms = map;
  localStorage.setItem(PERM_STORAGE_KEY, JSON.stringify(map));
}

export function resetRolePermissions(): RolePermissionMap {
  const def = defaultRolePermissions();
  saveRolePermissions(def);
  return def;
}

export function hasRolePermission(roles: AppRole[] | string[], key: PermissionKey): boolean {
  if (roles.includes("admin")) return true; // Owner always has 100% full access
  const map = getRolePermissions();
  if (roles.includes("manager") && map.manager[key]) return true;
  if (roles.includes("cashier") && map.cashier[key]) return true;
  return false;
}

/* ---------------------------------------------------------------- Persistent Staff Directory */

export interface StaffMemberRecord {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: AppRole;
  status: "active" | "inactive";
  joinedDate: string;
  /** True only when a real local sign-in account is linked to this profile. */
  hasLoginAccount?: boolean;
}

const STAFF_STORAGE_KEY = "liv:staff-directory-v1";

const INITIAL_STAFF: StaffMemberRecord[] = [
  {
    id: PRESET_PROFILES.admin.id,
    name: PRESET_PROFILES.admin.name,
    email: PRESET_PROFILES.admin.email,
    phone: "01000000001",
    role: "admin",
    status: "active",
    joinedDate: "2024-01-01",
  },
  {
    id: PRESET_PROFILES.manager.id,
    name: PRESET_PROFILES.manager.name,
    email: PRESET_PROFILES.manager.email,
    phone: "01000000002",
    role: "manager",
    status: "active",
    joinedDate: "2024-02-15",
  },
  {
    id: PRESET_PROFILES.cashier.id,
    name: PRESET_PROFILES.cashier.name,
    email: PRESET_PROFILES.cashier.email,
    phone: "01000000003",
    role: "cashier",
    status: "active",
    joinedDate: "2024-03-10",
  },
];

export function getStoredStaffList(): StaffMemberRecord[] {
  if (typeof window === "undefined") return INITIAL_STAFF;
  try {
    const raw = localStorage.getItem(STAFF_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(STAFF_STORAGE_KEY, JSON.stringify(INITIAL_STAFF));
      return INITIAL_STAFF;
    }
    return JSON.parse(raw);
  } catch {
    return INITIAL_STAFF;
  }
}

export function saveStoredStaffList(list: StaffMemberRecord[]): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(STAFF_STORAGE_KEY, JSON.stringify(list));
}
