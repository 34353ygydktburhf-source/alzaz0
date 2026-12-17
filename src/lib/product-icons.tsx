import React from "react";

export type ProductDomainId =
  | "grocery"
  | "produce"
  | "butchery"
  | "bakery"
  | "cafe"
  | "electronics"
  | "fashion"
  | "pharmacy"
  | "household";

export interface ProductDomainMeta {
  id: ProductDomainId;
  label: string;
  accentClass: string;
}

export const PRODUCT_DOMAINS: ProductDomainMeta[] = [
  { id: "grocery", label: "بقالة وسوبرماركت", accentClass: "text-sky-600 bg-sky-500/10" },
  { id: "produce", label: "خضروات وفواكه", accentClass: "text-emerald-600 bg-emerald-500/10" },
  { id: "butchery", label: "لحوم ودواجن وأسماك", accentClass: "text-rose-600 bg-rose-500/10" },
  { id: "bakery", label: "مخبوزات وحلويات", accentClass: "text-amber-600 bg-amber-500/10" },
  { id: "cafe", label: "مطاعم وكافيهات", accentClass: "text-orange-600 bg-orange-500/10" },
  {
    id: "electronics",
    label: "إلكترونيات وتقنية",
    accentClass: "text-indigo-600 bg-indigo-500/10",
  },
  { id: "fashion", label: "ملابس وأحذية وموضة", accentClass: "text-fuchsia-600 bg-fuchsia-500/10" },
  { id: "pharmacy", label: "صيدلية وعناية شخصية", accentClass: "text-teal-600 bg-teal-500/10" },
  { id: "household", label: "منظفات وأدوات منزلية", accentClass: "text-cyan-600 bg-cyan-500/10" },
];

export interface SystemProductIconMeta {
  key: string;
  label: string;
  domain: ProductDomainId;
  bgClass: string;
  render: (className?: string) => React.ReactNode;
}

const STORAGE_ICON_MAP_KEY = "liv:product-icons-map";

export function getStoredProductIcon(productId?: string | null): string | null {
  if (!productId || typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_ICON_MAP_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, string>;
    return map[productId] ?? null;
  } catch {
    return null;
  }
}

export function setStoredProductIcon(productId: string, iconKey: string | null): void {
  if (typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem(STORAGE_ICON_MAP_KEY);
    const map: Record<string, string> = raw ? JSON.parse(raw) : {};
    if (iconKey) {
      map[productId] = iconKey;
    } else {
      delete map[productId];
    }
    localStorage.setItem(STORAGE_ICON_MAP_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}


const STORAGE_CATEGORY_ICON_MAP_KEY = "liv:category-icons-map";

export function getStoredCategoryIcon(categoryId?: string | null): string | null {
  if (!categoryId || typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_CATEGORY_ICON_MAP_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, string>;
    return map[categoryId] ?? null;
  } catch {
    return null;
  }
}

export function setStoredCategoryIcon(categoryId: string, iconKey: string | null): void {
  if (typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem(STORAGE_CATEGORY_ICON_MAP_KEY);
    const map: Record<string, string> = raw ? JSON.parse(raw) : {};
    if (iconKey) {
      map[categoryId] = iconKey;
    } else {
      delete map[categoryId];
    }
    localStorage.setItem(STORAGE_CATEGORY_ICON_MAP_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export const SYSTEM_PRODUCT_ICONS: SystemProductIconMeta[] = [
  /* ── 1. GROCERY & SUPERMARKET ── */
  {
    key: "milk",
    label: "حليب / ألبان",
    domain: "grocery",
    bgClass: "bg-sky-500/12 border-sky-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <linearGradient
            id="milk-body"
            x1="14"
            y1="14"
            x2="34"
            y2="44"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#FFFFFF" />
            <stop offset="1" stopColor="#DCEEFB" />
          </linearGradient>
          <linearGradient
            id="milk-band"
            x1="14"
            y1="24"
            x2="34"
            y2="34"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#38BDF8" />
            <stop offset="1" stopColor="#0284C7" />
          </linearGradient>
        </defs>
        <path d="M18 6h12l2 6H16l2-6z" fill="#7DD3FC" />
        <rect x="19" y="4" width="10" height="4" rx="1.5" fill="#0284C7" />
        <path
          d="M16 12h16l3 6v23a3 3 0 0 1-3 3H16a3 3 0 0 1-3-3V18l3-6z"
          fill="url(#milk-body)"
          stroke="#BAE6FD"
          strokeWidth="1.5"
        />
        <rect x="13.5" y="23" width="21" height="10" fill="url(#milk-band)" />
        <circle cx="24" cy="28" r="3" fill="#FFFFFF" fillOpacity="0.9" />
      </svg>
    ),
  },
  {
    key: "cheese",
    label: "جبنة / أجبان",
    domain: "grocery",
    bgClass: "bg-amber-500/12 border-amber-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <linearGradient
            id="cheese-top"
            x1="8"
            y1="12"
            x2="40"
            y2="24"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#FDE047" />
            <stop offset="1" stopColor="#FACC15" />
          </linearGradient>
          <linearGradient
            id="cheese-front"
            x1="8"
            y1="22"
            x2="40"
            y2="40"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#FBBF24" />
            <stop offset="1" stopColor="#D97706" />
          </linearGradient>
        </defs>
        <path d="M8 22L28 10l12 10-32 2z" fill="url(#cheese-top)" />
        <path d="M8 22h32v14a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3V22z" fill="url(#cheese-front)" />
        <circle cx="17" cy="29" r="3.2" fill="#B45309" fillOpacity="0.45" />
        <circle cx="29" cy="33" r="2.4" fill="#B45309" fillOpacity="0.45" />
        <circle cx="33" cy="26" r="1.8" fill="#B45309" fillOpacity="0.45" />
      </svg>
    ),
  },
  {
    key: "tea",
    label: "شاي / أعشاب",
    domain: "grocery",
    bgClass: "bg-emerald-500/12 border-emerald-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <linearGradient
            id="tea-box"
            x1="10"
            y1="12"
            x2="38"
            y2="42"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#34D399" />
            <stop offset="1" stopColor="#059669" />
          </linearGradient>
        </defs>
        <rect x="10" y="12" width="28" height="30" rx="4" fill="url(#tea-box)" />
        <rect x="10" y="12" width="28" height="7" rx="3" fill="#047857" />
        <circle cx="24" cy="29" r="7" fill="#ECFDF5" fillOpacity="0.9" />
        <path d="M24 24c3 2.5 3.5 6.5 0 10-3.5-3.5-3-7.5 0-10z" fill="#10B981" />
      </svg>
    ),
  },
  {
    key: "oil",
    label: "زيت طعام",
    domain: "grocery",
    bgClass: "bg-yellow-500/12 border-yellow-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <linearGradient
            id="oil-grad"
            x1="16"
            y1="14"
            x2="32"
            y2="44"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#FDE047" />
            <stop offset="1" stopColor="#CA8A04" />
          </linearGradient>
        </defs>
        <rect x="20" y="4" width="8" height="5" rx="1.5" fill="#EF4444" />
        <path
          d="M21 9h6l2 7c3 2 5 6 5 11v13a4 4 0 0 1-4 4H18a4 4 0 0 1-4-4V27c0-5 2-9 5-11l2-7z"
          fill="url(#oil-grad)"
        />
        <rect x="16" y="25" width="16" height="9" rx="2" fill="#FFFBEB" fillOpacity="0.85" />
        <circle cx="24" cy="29.5" r="2.5" fill="#EAB308" />
      </svg>
    ),
  },
  {
    key: "rice",
    label: "أرز / بقوليات",
    domain: "grocery",
    bgClass: "bg-stone-500/12 border-stone-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <linearGradient
            id="rice-bag"
            x1="12"
            y1="10"
            x2="36"
            y2="42"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#F5F5F4" />
            <stop offset="1" stopColor="#D6D3D1" />
          </linearGradient>
        </defs>
        <path d="M16 8h16l-2 5H18l-2-5z" fill="#EA580C" />
        <rect
          x="11"
          y="12"
          width="26"
          height="31"
          rx="5"
          fill="url(#rice-bag)"
          stroke="#A8A29E"
          strokeWidth="1.2"
        />
        <rect x="14" y="21" width="20" height="12" rx="3" fill="#EA580C" />
        <ellipse cx="20" cy="27" rx="2" ry="1.2" fill="#FFF" />
        <ellipse cx="24" cy="27" rx="2" ry="1.2" fill="#FFF" />
        <ellipse cx="28" cy="27" rx="2" ry="1.2" fill="#FFF" />
      </svg>
    ),
  },
  {
    key: "pasta",
    label: "مكرونة / سباغيتي",
    domain: "grocery",
    bgClass: "bg-orange-500/12 border-orange-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <linearGradient
            id="pasta-bg"
            x1="12"
            y1="8"
            x2="36"
            y2="42"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#FB923C" />
            <stop offset="1" stopColor="#DC2626" />
          </linearGradient>
        </defs>
        <rect x="12" y="8" width="24" height="34" rx="4" fill="url(#pasta-bg)" />
        <rect x="15" y="15" width="18" height="18" rx="3" fill="#FEF3C7" />
        <path
          d="M18 18v12M22 18v12M26 18v12M30 18v12"
          stroke="#F59E0B"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </svg>
    ),
  },
  {
    key: "sugar",
    label: "سكر / دقيق",
    domain: "grocery",
    bgClass: "bg-blue-500/12 border-blue-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <linearGradient
            id="sugar-bag"
            x1="12"
            y1="10"
            x2="36"
            y2="42"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#EFF6FF" />
            <stop offset="1" stopColor="#BFDBFE" />
          </linearGradient>
        </defs>
        <rect
          x="12"
          y="10"
          width="24"
          height="32"
          rx="4"
          fill="url(#sugar-bag)"
          stroke="#60A5FA"
          strokeWidth="1.5"
        />
        <rect x="12" y="21" width="24" height="10" fill="#2563EB" />
        <rect x="20" y="24" width="3.5" height="3.5" rx="0.7" fill="#FFF" />
        <rect x="25" y="24" width="3.5" height="3.5" rx="0.7" fill="#FFF" />
      </svg>
    ),
  },
  {
    key: "honey",
    label: "عسل / مربى",
    domain: "grocery",
    bgClass: "bg-amber-500/12 border-amber-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <linearGradient
            id="honey-jar"
            x1="14"
            y1="14"
            x2="34"
            y2="42"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#FBBF24" />
            <stop offset="1" stopColor="#B45309" />
          </linearGradient>
        </defs>
        <rect x="16" y="7" width="16" height="6" rx="2" fill="#78350F" />
        <rect x="13" y="13" width="22" height="29" rx="6" fill="url(#honey-jar)" />
        <path d="M13 18c4 3 8 0 11 2s7 0 11-2v-5H13v5z" fill="#FDE68A" fillOpacity="0.6" />
        <rect x="17" y="24" width="14" height="8" rx="2" fill="#FFFBEB" fillOpacity="0.9" />
      </svg>
    ),
  },
  {
    key: "juice",
    label: "عصير / مشروبات",
    domain: "grocery",
    bgClass: "bg-orange-500/12 border-orange-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <linearGradient
            id="juice-box"
            x1="14"
            y1="12"
            x2="34"
            y2="42"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#FB923C" />
            <stop offset="1" stopColor="#EA580C" />
          </linearGradient>
        </defs>
        <path
          d="M27 5l4 2-3 7"
          stroke="#EF4444"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect x="14" y="13" width="20" height="29" rx="3" fill="url(#juice-box)" />
        <circle cx="24" cy="28" r="6" fill="#FDE047" />
        <circle cx="24" cy="28" r="4.5" fill="#F97316" fillOpacity="0.5" />
      </svg>
    ),
  },
  {
    key: "water",
    label: "مياه معدنية",
    domain: "grocery",
    bgClass: "bg-cyan-500/12 border-cyan-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <linearGradient
            id="water-btl"
            x1="16"
            y1="12"
            x2="32"
            y2="44"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#67E8F9" />
            <stop offset="1" stopColor="#0284C7" />
          </linearGradient>
        </defs>
        <rect x="20" y="4" width="8" height="4" rx="1.5" fill="#0369A1" />
        <path d="M19 8h10l3 8v23a4 4 0 0 1-4 4H20a4 4 0 0 1-4-4V16l3-8z" fill="url(#water-btl)" />
        <rect x="16" y="23" width="16" height="8" fill="#FFFFFF" fillOpacity="0.85" />
        <path d="M24 24.5c2 2 2 4 0 5-2-1-2-3 0-5z" fill="#0284C7" />
      </svg>
    ),
  },
  {
    key: "chocolate",
    label: "شوكولاتة / سناكس",
    domain: "grocery",
    bgClass: "bg-amber-900/15 border-amber-900/25",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <linearGradient
            id="choco-bar"
            x1="12"
            y1="8"
            x2="36"
            y2="40"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#92400E" />
            <stop offset="1" stopColor="#451A03" />
          </linearGradient>
        </defs>
        <rect x="12" y="7" width="24" height="34" rx="3" fill="url(#choco-bar)" />
        <rect x="15" y="10" width="8" height="6" rx="1" fill="#B45309" />
        <rect x="25" y="10" width="8" height="6" rx="1" fill="#B45309" />
        <rect x="15" y="18" width="8" height="6" rx="1" fill="#B45309" />
        <rect x="25" y="18" width="8" height="6" rx="1" fill="#B45309" />
        <path d="M11 26h26v13a3 3 0 0 1-3 3H14a3 3 0 0 1-3-3V26z" fill="#EF4444" />
      </svg>
    ),
  },
  {
    key: "eggs",
    label: "بيض طازج",
    domain: "grocery",
    bgClass: "bg-orange-400/12 border-orange-400/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <linearGradient id="egg-1" x1="16" y1="8" x2="32" y2="38" gradientUnits="userSpaceOnUse">
            <stop stopColor="#FEF3C7" />
            <stop offset="1" stopColor="#F59E0B" />
          </linearGradient>
        </defs>
        <path d="M24 8c-7 0-12 11-12 20a12 12 0 0 0 24 0c0-9-5-20-12-20z" fill="url(#egg-1)" />
        <ellipse
          cx="20"
          cy="18"
          rx="2.5"
          ry="5"
          transform="rotate(-15 20 18)"
          fill="#FFFFFF"
          fillOpacity="0.6"
        />
      </svg>
    ),
  },

  /* ── 2. PRODUCE (FRUITS & VEGETABLES) ── */
  {
    key: "apple",
    label: "تفاح / فواكه",
    domain: "produce",
    bgClass: "bg-red-500/12 border-red-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <radialGradient
            id="apple-grad"
            cx="0"
            cy="0"
            r="1"
            gradientUnits="userSpaceOnUse"
            gradientTransform="translate(20 20) rotate(50) scale(22)"
          >
            <stop stopColor="#FCA5A5" />
            <stop offset="0.4" stopColor="#EF4444" />
            <stop offset="1" stopColor="#B91C1C" />
          </radialGradient>
        </defs>
        <path d="M24 12c0-4 3-6 6-6" stroke="#78350F" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M24 11c-3-4-8-4-9 0 3 2 6 2 9 0z" fill="#22C55E" />
        <path
          d="M24 14c-7-2-14 3-14 13 0 9 6 16 11 16 2 0 3-1 3-1s1 1 3 1c5 0 11-7 11-16 0-10-7-15-14-13z"
          fill="url(#apple-grad)"
        />
        <ellipse
          cx="17"
          cy="21"
          rx="2"
          ry="4"
          transform="rotate(-20 17 21)"
          fill="#FFFFFF"
          fillOpacity="0.35"
        />
      </svg>
    ),
  },
  {
    key: "tomato",
    label: "طماطم / خضار",
    domain: "produce",
    bgClass: "bg-rose-500/12 border-rose-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <radialGradient
            id="tomato-grad"
            cx="0"
            cy="0"
            r="1"
            gradientUnits="userSpaceOnUse"
            gradientTransform="translate(20 22) rotate(45) scale(20)"
          >
            <stop stopColor="#F87171" />
            <stop offset="1" stopColor="#DC2626" />
          </radialGradient>
        </defs>
        <circle cx="24" cy="27" r="15" fill="url(#tomato-grad)" />
        <path
          d="M24 8v6M18 12l6 2 6-2M19 16l5-2 5 2"
          stroke="#16A34A"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <ellipse
          cx="18"
          cy="21"
          rx="2.5"
          ry="1.5"
          transform="rotate(-30 18 21)"
          fill="#FFF"
          fillOpacity="0.45"
        />
      </svg>
    ),
  },
  {
    key: "banana",
    label: "موز",
    domain: "produce",
    bgClass: "bg-yellow-500/12 border-yellow-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <linearGradient
            id="banana-grad"
            x1="10"
            y1="36"
            x2="38"
            y2="10"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#FACC15" />
            <stop offset="1" stopColor="#EAB308" />
          </linearGradient>
        </defs>
        <path
          d="M10 34c10 6 26 2 30-20 0-3-2-5-4-4-2 10-12 18-24 18-3 0-4 4-2 6z"
          fill="url(#banana-grad)"
        />
        <path d="M36 10l2-2" stroke="#78350F" strokeWidth="3" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    key: "orange",
    label: "برتقال / يوسفي",
    domain: "produce",
    bgClass: "bg-orange-500/12 border-orange-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <radialGradient
            id="orange-grad"
            cx="0"
            cy="0"
            r="1"
            gradientUnits="userSpaceOnUse"
            gradientTransform="translate(20 20) rotate(45) scale(20)"
          >
            <stop stopColor="#FDBA74" />
            <stop offset="0.5" stopColor="#F97316" />
            <stop offset="1" stopColor="#C2410C" />
          </radialGradient>
        </defs>
        <circle cx="24" cy="26" r="15" fill="url(#orange-grad)" />
        <path d="M24 11c2-4 7-4 8-1-3 2-6 2-8 1z" fill="#22C55E" />
      </svg>
    ),
  },
  {
    key: "cucumber",
    label: "خيار / كوسة",
    domain: "produce",
    bgClass: "bg-green-500/12 border-green-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <linearGradient
            id="cuc-grad"
            x1="12"
            y1="36"
            x2="36"
            y2="12"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#4ADE80" />
            <stop offset="1" stopColor="#15803D" />
          </linearGradient>
        </defs>
        <rect
          x="8"
          y="20"
          width="34"
          height="11"
          rx="5.5"
          transform="rotate(-40 24 24)"
          fill="url(#cuc-grad)"
        />
        <circle cx="22" cy="22" r="1" fill="#DCFCE7" />
        <circle cx="27" cy="20" r="1" fill="#DCFCE7" />
      </svg>
    ),
  },
  {
    key: "carrot",
    label: "جزر",
    domain: "produce",
    bgClass: "bg-orange-500/12 border-orange-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <linearGradient
            id="carrot-grad"
            x1="14"
            y1="34"
            x2="34"
            y2="14"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#FB923C" />
            <stop offset="1" stopColor="#EA580C" />
          </linearGradient>
        </defs>
        <path
          d="M31 12l6-4M34 15l6-1M30 11l1-6"
          stroke="#22C55E"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <path d="M12 37l16-24a5 5 0 0 1 7 7L12 37z" fill="url(#carrot-grad)" />
      </svg>
    ),
  },

  /* ── 3. BUTCHERY & SEAFOOD ── */
  {
    key: "meat",
    label: "لحوم / ستيك",
    domain: "butchery",
    bgClass: "bg-rose-500/12 border-rose-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <linearGradient
            id="meat-grad"
            x1="10"
            y1="14"
            x2="38"
            y2="38"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#F43F5E" />
            <stop offset="1" stopColor="#9F1239" />
          </linearGradient>
        </defs>
        <path
          d="M12 22c0-7 7-11 16-11 8 0 12 5 12 11 0 9-6 15-16 15-7 0-12-5-12-15z"
          fill="url(#meat-grad)"
        />
        <circle cx="21" cy="23" r="4" fill="#FFF1F2" />
        <path d="M29 19c2 3 1 7-2 9" stroke="#FECDD3" strokeWidth="2" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    key: "chicken",
    label: "دواجن / فراخ",
    domain: "butchery",
    bgClass: "bg-amber-600/12 border-amber-600/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <linearGradient
            id="chick-grad"
            x1="14"
            y1="12"
            x2="34"
            y2="36"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#F59E0B" />
            <stop offset="1" stopColor="#B45309" />
          </linearGradient>
        </defs>
        <path d="M12 33l6-6" stroke="#FEF3C7" strokeWidth="4" strokeLinecap="round" />
        <circle cx="11" cy="34" r="2.5" fill="#FEF3C7" />
        <path
          d="M17 27c0-8 6-15 14-15 5 0 8 4 8 9 0 7-6 13-14 13-4 0-8-3-8-7z"
          fill="url(#chick-grad)"
        />
      </svg>
    ),
  },
  {
    key: "fish",
    label: "أسماك / مأكولات بحرية",
    domain: "butchery",
    bgClass: "bg-blue-500/12 border-blue-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <linearGradient
            id="fish-grad"
            x1="12"
            y1="16"
            x2="36"
            y2="32"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#60A5FA" />
            <stop offset="1" stopColor="#1D4ED8" />
          </linearGradient>
        </defs>
        <path d="M34 24l8-7v14l-8-7z" fill="#3B82F6" />
        <path d="M8 24c5-8 19-10 28 0-9 10-23 8-28 0z" fill="url(#fish-grad)" />
        <circle cx="15" cy="22" r="2" fill="#FFFFFF" />
      </svg>
    ),
  },

  /* ── 4. BAKERY & SWEETS ── */
  {
    key: "bread",
    label: "خبز / مخابز",
    domain: "bakery",
    bgClass: "bg-amber-500/12 border-amber-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <linearGradient
            id="bread-grad"
            x1="10"
            y1="14"
            x2="38"
            y2="36"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#FBBF24" />
            <stop offset="1" stopColor="#B45309" />
          </linearGradient>
        </defs>
        <path
          d="M10 20c0-5 6-8 14-8s14 3 14 8c0 2-1 3-2 4v11a3 3 0 0 1-3 3H15a3 3 0 0 1-3-3V24c-1-1-2-2-2-4z"
          fill="url(#bread-grad)"
        />
        <path
          d="M18 16l3 4M24 15l3 4M30 16l2 3"
          stroke="#FEF3C7"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    ),
  },
  {
    key: "cake",
    label: "كيك / حلويات",
    domain: "bakery",
    bgClass: "bg-pink-500/12 border-pink-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <linearGradient
            id="cake-grad"
            x1="12"
            y1="20"
            x2="36"
            y2="38"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#F472B6" />
            <stop offset="1" stopColor="#DB2777" />
          </linearGradient>
        </defs>
        <rect x="10" y="22" width="28" height="16" rx="3" fill="url(#cake-grad)" />
        <path d="M10 24c4 3 8 0 14 2s10 0 14-2v-3H10v3z" fill="#FCE7F3" />
        <circle cx="24" cy="14" r="3" fill="#EF4444" />
      </svg>
    ),
  },

  /* ── 5. CAFE & RESTAURANTS ── */
  {
    key: "coffee",
    label: "قهوة / كافيه",
    domain: "cafe",
    bgClass: "bg-amber-800/15 border-amber-800/25",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <linearGradient
            id="coffee-cup"
            x1="12"
            y1="16"
            x2="34"
            y2="38"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#FDE68A" />
            <stop offset="1" stopColor="#D97706" />
          </linearGradient>
        </defs>
        <path d="M12 18h20v12a9 9 0 0 1-9 9h-2a9 9 0 0 1-9-9V18z" fill="url(#coffee-cup)" />
        <path d="M32 20h3a4 4 0 0 1 0 8h-3" stroke="#D97706" strokeWidth="3" />
        <path
          d="M18 12c0-2 2-3 2-5M25 12c0-2 2-3 2-5"
          stroke="#92400E"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    ),
  },
  {
    key: "burger",
    label: "برجر / وجبات سريعة",
    domain: "cafe",
    bgClass: "bg-orange-500/12 border-orange-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <path d="M10 21c0-6 6-10 14-10s14 4 14 10H10z" fill="#F59E0B" />
        <rect x="9" y="22" width="30" height="4" rx="2" fill="#22C55E" />
        <rect x="10" y="27" width="28" height="5" rx="2" fill="#78350F" />
        <path d="M10 33h28v3a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4v-3z" fill="#F59E0B" />
      </svg>
    ),
  },
  {
    key: "pizza",
    label: "بيتزا",
    domain: "cafe",
    bgClass: "bg-red-500/12 border-red-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <path d="M24 8L8 38c10 4 22 4 32 0L24 8z" fill="#FACC15" />
        <path d="M8 38c10 4 22 4 32 0l-2-4c-8 3-20 3-28 0l-2 4z" fill="#D97706" />
        <circle cx="24" cy="22" r="2.5" fill="#EF4444" />
        <circle cx="19" cy="30" r="2.5" fill="#EF4444" />
        <circle cx="29" cy="30" r="2.5" fill="#EF4444" />
      </svg>
    ),
  },

  /* ── 6. ELECTRONICS & TECH ── */
  {
    key: "smartphone",
    label: "موبايل / هاتف ذكي",
    domain: "electronics",
    bgClass: "bg-blue-500/12 border-blue-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <linearGradient
            id="phone-scr"
            x1="15"
            y1="8"
            x2="33"
            y2="40"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#38BDF8" />
            <stop offset="1" stopColor="#6366F1" />
          </linearGradient>
        </defs>
        <rect x="13" y="5" width="22" height="38" rx="4" fill="#1E293B" />
        <rect x="15" y="8" width="18" height="30" rx="2" fill="url(#phone-scr)" />
        <circle cx="24" cy="40.5" r="1.5" fill="#94A3B8" />
      </svg>
    ),
  },
  {
    key: "screen",
    label: "شاشة / تلفزيون",
    domain: "electronics",
    bgClass: "bg-indigo-500/12 border-indigo-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <linearGradient
            id="mon-scr"
            x1="8"
            y1="10"
            x2="40"
            y2="32"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#818CF8" />
            <stop offset="1" stopColor="#4F46E5" />
          </linearGradient>
        </defs>
        <rect x="6" y="8" width="36" height="24" rx="3" fill="#1E293B" />
        <rect x="8" y="10" width="32" height="20" rx="1.5" fill="url(#mon-scr)" />
        <path d="M20 32h8l2 6H18l2-6z" fill="#475569" />
        <rect x="15" y="38" width="18" height="2.5" rx="1" fill="#334155" />
      </svg>
    ),
  },
  {
    key: "headphones",
    label: "سماعات رأس",
    domain: "electronics",
    bgClass: "bg-purple-500/12 border-purple-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <path
          d="M10 26v-2a14 14 0 0 1 28 0v2"
          stroke="#6366F1"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <rect x="7" y="24" width="7" height="13" rx="3.5" fill="#4F46E5" />
        <rect x="34" y="24" width="7" height="13" rx="3.5" fill="#4F46E5" />
      </svg>
    ),
  },
  {
    key: "charger",
    label: "شاحن / كابل",
    domain: "electronics",
    bgClass: "bg-emerald-500/12 border-emerald-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <rect x="16" y="10" width="16" height="26" rx="4" fill="#10B981" />
        <path d="M25 16l-5 8h4l-1 6 5-8h-4l1-6z" fill="#FEF08A" />
      </svg>
    ),
  },

  /* ── 7. FASHION & APPAREL ── */
  {
    key: "shirt",
    label: "ملابس / قميص",
    domain: "fashion",
    bgClass: "bg-fuchsia-500/12 border-fuchsia-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <linearGradient
            id="shirt-grad"
            x1="12"
            y1="10"
            x2="36"
            y2="40"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#E879F9" />
            <stop offset="1" stopColor="#A21CAF" />
          </linearGradient>
        </defs>
        <path d="M16 9l-8 6 4 7 4-2v19h16V20l4 2 4-7-8-6c-2 3-10 3-12 0z" fill="url(#shirt-grad)" />
      </svg>
    ),
  },
  {
    key: "shoes",
    label: "أحذية",
    domain: "fashion",
    bgClass: "bg-indigo-500/12 border-indigo-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <path d="M8 31h32v5a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2v-5z" fill="#E2E8F0" />
        <path d="M10 31V18l7-4c3 4 8 6 13 6l8 5v6H10z" fill="#3B82F6" />
      </svg>
    ),
  },

  /* ── 8. PHARMACY & PERSONAL CARE ── */
  {
    key: "medicine",
    label: "أدوية / صيدلية",
    domain: "pharmacy",
    bgClass: "bg-teal-500/12 border-teal-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <rect
          x="11"
          y="18"
          width="26"
          height="12"
          rx="6"
          transform="rotate(-35 24 24)"
          fill="#14B8A6"
        />
        <path d="M24 24l10-7c2 3 1 7-2 9l-5 3-3-5z" fill="#F43F5E" />
      </svg>
    ),
  },
  {
    key: "perfume",
    label: "عطور / مستحضرات تجميل",
    domain: "pharmacy",
    bgClass: "bg-pink-500/12 border-pink-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <rect x="20" y="6" width="8" height="6" rx="1.5" fill="#F59E0B" />
        <rect
          x="12"
          y="14"
          width="24"
          height="27"
          rx="6"
          fill="#FBCFE8"
          stroke="#EC4899"
          strokeWidth="1.5"
        />
        <rect x="17" y="22" width="14" height="10" rx="2" fill="#FFFFFF" />
      </svg>
    ),
  },

  /* ── 9. HOUSEHOLD & DETERGENTS ── */
  {
    key: "detergent",
    label: "منظفات / غسيل",
    domain: "household",
    bgClass: "bg-cyan-500/12 border-cyan-500/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <rect x="19" y="5" width="10" height="5" rx="1.5" fill="#0284C7" />
        <path d="M16 10h16l4 9v20a4 4 0 0 1-4 4H16a4 4 0 0 1-4-4V19l4-9z" fill="#06B6D4" />
        <circle cx="24" cy="28" r="5" fill="#CFFAFE" />
      </svg>
    ),
  },
  {
    key: "tissues",
    label: "مناديل / ورق",
    domain: "household",
    bgClass: "bg-sky-400/12 border-sky-400/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <path d="M18 14c3-5 9-5 12 0l-2 7H20l-2-7z" fill="#FFFFFF" />
        <rect x="10" y="20" width="28" height="18" rx="4" fill="#38BDF8" />
        <ellipse cx="24" cy="24" rx="6" ry="2" fill="#0284C7" />
      </svg>
    ),
  },
  {
    key: "box",
    label: "منتج عام",
    domain: "grocery",
    bgClass: "bg-primary/10 border-primary/20",
    render: (c = "size-6") => (
      <svg viewBox="0 0 48 48" className={c} fill="none">
        <defs>
          <linearGradient
            id="box-grad"
            x1="10"
            y1="12"
            x2="38"
            y2="40"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#FBBF24" />
            <stop offset="1" stopColor="#D97706" />
          </linearGradient>
        </defs>
        <path d="M24 6l16 8v20l-16 8-16-8V14l16-8z" fill="url(#box-grad)" />
        <path d="M24 6l16 8-16 8-16-8 16-8z" fill="#FDE68A" />
        <path d="M24 22v20" stroke="#92400E" strokeWidth="1.5" />
      </svg>
    ),
  },
];

const ICON_MAP = new Map<string, SystemProductIconMeta>(
  SYSTEM_PRODUCT_ICONS.map((i) => [i.key, i]),
);

/**
 * Intelligent icon resolver:
 * 1. Explicit key
 * 2. Stored user selection in localStorage for productId
 * 3. Smart Arabic/English keyword matching across all 9 domains
 */
export function resolveProductIcon(
  name: string,
  productId?: string | null,
  explicitKey?: string | null,
): SystemProductIconMeta {
  if (explicitKey && ICON_MAP.has(explicitKey)) {
    return ICON_MAP.get(explicitKey)!;
  }

  const stored = getStoredProductIcon(productId);
  if (stored && ICON_MAP.has(stored)) {
    return ICON_MAP.get(stored)!;
  }

  const lower = name.toLowerCase();

  // Grocery
  if (
    lower.includes("حليب") ||
    lower.includes("لبن") ||
    lower.includes("milk") ||
    lower.includes("زبادي")
  )
    return ICON_MAP.get("milk")!;
  if (
    lower.includes("جبن") ||
    lower.includes("رومي") ||
    lower.includes("شيدر") ||
    lower.includes("cheese")
  )
    return ICON_MAP.get("cheese")!;
  if (
    lower.includes("شاي") ||
    lower.includes("نعناع") ||
    lower.includes("ينسون") ||
    lower.includes("tea")
  )
    return ICON_MAP.get("tea")!;
  if (lower.includes("زيت") || lower.includes("oil")) return ICON_MAP.get("oil")!;
  if (
    lower.includes("أرز") ||
    lower.includes("ارز") ||
    lower.includes("عدس") ||
    lower.includes("فول") ||
    lower.includes("rice")
  )
    return ICON_MAP.get("rice")!;
  if (
    lower.includes("مكرون") ||
    lower.includes("معكرون") ||
    lower.includes("سباغيتي") ||
    lower.includes("pasta")
  )
    return ICON_MAP.get("pasta")!;
  if (
    lower.includes("سكر") ||
    lower.includes("دقيق") ||
    lower.includes("ملح") ||
    lower.includes("sugar")
  )
    return ICON_MAP.get("sugar")!;
  if (lower.includes("عسل") || lower.includes("مربى") || lower.includes("honey"))
    return ICON_MAP.get("honey")!;
  if (
    lower.includes("عصير") ||
    lower.includes("بيبسي") ||
    lower.includes("كولا") ||
    lower.includes("juice")
  )
    return ICON_MAP.get("juice")!;
  if (lower.includes("مياه") || lower.includes("ماء") || lower.includes("water"))
    return ICON_MAP.get("water")!;
  if (
    lower.includes("شوكولا") ||
    lower.includes("بسكوت") ||
    lower.includes("كاكاو") ||
    lower.includes("شيبسي") ||
    lower.includes("chocolate")
  )
    return ICON_MAP.get("chocolate")!;
  if (lower.includes("بيض") || lower.includes("egg")) return ICON_MAP.get("eggs")!;

  // Produce
  if (lower.includes("تفاح") || lower.includes("apple")) return ICON_MAP.get("apple")!;
  if (lower.includes("طماط") || lower.includes("صلصة") || lower.includes("tomato"))
    return ICON_MAP.get("tomato")!;
  if (lower.includes("موز") || lower.includes("banana")) return ICON_MAP.get("banana")!;
  if (
    lower.includes("برتقال") ||
    lower.includes("يوسفي") ||
    lower.includes("ليمون") ||
    lower.includes("orange")
  )
    return ICON_MAP.get("orange")!;
  if (
    lower.includes("خيار") ||
    lower.includes("كوسة") ||
    lower.includes("فلفل") ||
    lower.includes("cucumber")
  )
    return ICON_MAP.get("cucumber")!;
  if (lower.includes("جزر") || lower.includes("بطاط") || lower.includes("carrot"))
    return ICON_MAP.get("carrot")!;

  // Butchery
  if (
    lower.includes("لحم") ||
    lower.includes("ستيك") ||
    lower.includes("كفتة") ||
    lower.includes("meat")
  )
    return ICON_MAP.get("meat")!;
  if (
    lower.includes("دجاج") ||
    lower.includes("فراخ") ||
    lower.includes("بانيه") ||
    lower.includes("chicken")
  )
    return ICON_MAP.get("chicken")!;
  if (
    lower.includes("سمك") ||
    lower.includes("تونة") ||
    lower.includes("سردين") ||
    lower.includes("fish")
  )
    return ICON_MAP.get("fish")!;

  // Bakery
  if (
    lower.includes("خبز") ||
    lower.includes("عيش") ||
    lower.includes("توست") ||
    lower.includes("فينو") ||
    lower.includes("bread")
  )
    return ICON_MAP.get("bread")!;
  if (
    lower.includes("كيك") ||
    lower.includes("تورتة") ||
    lower.includes("حلويات") ||
    lower.includes("دونات") ||
    lower.includes("cake")
  )
    return ICON_MAP.get("cake")!;

  // Cafe
  if (
    lower.includes("قهوة") ||
    lower.includes("نسكافيه") ||
    lower.includes("اسبريسو") ||
    lower.includes("coffee")
  )
    return ICON_MAP.get("coffee")!;
  if (lower.includes("برجر") || lower.includes("ساندو") || lower.includes("burger"))
    return ICON_MAP.get("burger")!;
  if (lower.includes("بيتزا") || lower.includes("pizza")) return ICON_MAP.get("pizza")!;

  // Electronics
  if (
    lower.includes("موبايل") ||
    lower.includes("هاتف") ||
    lower.includes("ايفون") ||
    lower.includes("سامسونج") ||
    lower.includes("phone")
  )
    return ICON_MAP.get("smartphone")!;
  if (
    lower.includes("شاش") ||
    lower.includes("تلفزيون") ||
    lower.includes("monitor") ||
    lower.includes("tv")
  )
    return ICON_MAP.get("screen")!;
  if (lower.includes("سماع") || lower.includes("headphone") || lower.includes("earpod"))
    return ICON_MAP.get("headphones")!;
  if (
    lower.includes("شاحن") ||
    lower.includes("كابل") ||
    lower.includes("وصلة") ||
    lower.includes("charger") ||
    lower.includes("cable")
  )
    return ICON_MAP.get("charger")!;

  // Fashion
  if (
    lower.includes("قميص") ||
    lower.includes("تيشيرت") ||
    lower.includes("بنطلون") ||
    lower.includes("ملابس") ||
    lower.includes("shirt")
  )
    return ICON_MAP.get("shirt")!;
  if (
    lower.includes("حذاء") ||
    lower.includes("جزمة") ||
    lower.includes("كوتشي") ||
    lower.includes("shoe")
  )
    return ICON_MAP.get("shoes")!;

  // Pharmacy
  if (
    lower.includes("دواء") ||
    lower.includes("برشام") ||
    lower.includes("فيتامين") ||
    lower.includes("medicine")
  )
    return ICON_MAP.get("medicine")!;
  if (
    lower.includes("عطر") ||
    lower.includes("برفان") ||
    lower.includes("شامبو") ||
    lower.includes("كريم") ||
    lower.includes("perfume")
  )
    return ICON_MAP.get("perfume")!;

  // Household
  if (
    lower.includes("منظف") ||
    lower.includes("مسحوق") ||
    lower.includes("برسيل") ||
    lower.includes("اريال") ||
    lower.includes("صابون") ||
    lower.includes("detergent")
  )
    return ICON_MAP.get("detergent")!;
  if (lower.includes("مناديل") || lower.includes("tissue")) return ICON_MAP.get("tissues")!;

  return ICON_MAP.get("box")!;
}
