import { APP_NAME } from "@/lib/seo";

export interface StoreProfileSettings {
  storeName: string;
  storePhone: string;
  storeAddress: string;
  receiptFooter: string;
  taxPercent: number;
  storeLogoDataUrl?: string;
  hideTextWhenBanner?: boolean;
  autoPrintReceipt?: boolean;
  showSaleCompletedDialog?: boolean;
  barcodeSound?: boolean;
}

const KEY = "liv:store-profile-v1";
let cachedProfile: StoreProfileSettings | null = null;

export const DEFAULT_STORE_PROFILE: StoreProfileSettings = {
  storeName: "متجري",
  storePhone: "",
  storeAddress: "",
  receiptFooter: "شكراً لتسوقكم معنا! يسعدنا خدمتكم دائماً.",
  taxPercent: 0,
  storeLogoDataUrl: "",
  hideTextWhenBanner: true,
  autoPrintReceipt: false,
  showSaleCompletedDialog: true,
  barcodeSound: true,
};

export function getStoreProfileSettings(): StoreProfileSettings {
  if (typeof window === "undefined") return DEFAULT_STORE_PROFILE;
  if (cachedProfile) return cachedProfile;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) {
      cachedProfile = DEFAULT_STORE_PROFILE;
      return cachedProfile;
    }
    const next: StoreProfileSettings = { ...DEFAULT_STORE_PROFILE, ...JSON.parse(raw) };
    cachedProfile = next;
    return next;
  } catch {
    return DEFAULT_STORE_PROFILE;
  }
}

export function saveStoreProfileSettings(settings: StoreProfileSettings): void {
  if (typeof window === "undefined") return;
  cachedProfile = settings;
  localStorage.setItem(KEY, JSON.stringify(settings));
  window.dispatchEvent(new CustomEvent("liv:store-profile-updated"));
}
