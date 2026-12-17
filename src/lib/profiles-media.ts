export interface StaffProfileExtra {
  avatarDataUrl?: string;
  nationalId?: string;
  address?: string;
  salary?: string;
  hireDate?: string;
  notes?: string;
}

export interface CustomerProfileExtra {
  avatarDataUrl?: string;
  guaranteeImageDataUrl?: string;
  nationalId?: string;
}

const STAFF_MEDIA_KEY = "liv:staff-profiles-extra-v1";
const CUSTOMER_MEDIA_KEY = "liv:customer-profiles-extra-v1";

let cachedStaffMedia: Record<string, StaffProfileExtra> | null = null;
let cachedCustomerMedia: Record<string, CustomerProfileExtra> | null = null;

export function getStaffProfileExtra(staffId: string): StaffProfileExtra {
  if (typeof window === "undefined") return {};
  if (!cachedStaffMedia) {
    try {
      const raw = localStorage.getItem(STAFF_MEDIA_KEY);
      cachedStaffMedia = raw ? (JSON.parse(raw) as Record<string, StaffProfileExtra>) : {};
    } catch {
      cachedStaffMedia = {};
    }
  }
  return cachedStaffMedia[staffId] ?? {};
}

export function saveStaffProfileExtra(staffId: string, data: StaffProfileExtra): void {
  if (typeof window === "undefined") return;
  getStaffProfileExtra(staffId);
  cachedStaffMedia = { ...(cachedStaffMedia ?? {}), [staffId]: data };
  localStorage.setItem(STAFF_MEDIA_KEY, JSON.stringify(cachedStaffMedia));
  window.dispatchEvent(new CustomEvent("liv:staff-profile-updated"));
}

export function getCustomerProfileExtra(customerId: string): CustomerProfileExtra {
  if (typeof window === "undefined") return {};
  if (!cachedCustomerMedia) {
    try {
      const raw = localStorage.getItem(CUSTOMER_MEDIA_KEY);
      cachedCustomerMedia = raw ? (JSON.parse(raw) as Record<string, CustomerProfileExtra>) : {};
    } catch {
      cachedCustomerMedia = {};
    }
  }
  return cachedCustomerMedia[customerId] ?? {};
}

export function saveCustomerProfileExtra(customerId: string, data: CustomerProfileExtra): void {
  if (typeof window === "undefined") return;
  getCustomerProfileExtra(customerId);
  cachedCustomerMedia = { ...(cachedCustomerMedia ?? {}), [customerId]: data };
  localStorage.setItem(CUSTOMER_MEDIA_KEY, JSON.stringify(cachedCustomerMedia));
}

/** Compresses & resizes uploaded images automatically (max 256×256 WebP/JPEG ~15-30KB)
 *  so large phone photos never bloat localStorage or backup files. */
export function readImageFileAsDataUrl(
  file: File,
  maxDimension = 256,
  quality = 0.8,
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error("الملف المختار ليس صورة صالحة"));
      return;
    }
    // Safety cap on raw input (15 MB) to avoid freezing WebView2 on huge files
    if (file.size > 15 * 1024 * 1024) {
      reject(new Error("حجم الصورة الأصلي كبير جداً (الحد الأقصى 15 ميجابايت)"));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("فشل تحميل الصورة"));
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === "string" ? reader.result : "";
      if (!rawDataUrl) {
        reject(new Error("تعذر قراءة الصورة"));
        return;
      }
      const img = new Image();
      img.onerror = () => resolve(rawDataUrl);
      img.onload = () => {
        try {
          const width = img.naturalWidth || img.width;
          const height = img.naturalHeight || img.height;
          if (!width || !height) {
            resolve(rawDataUrl);
            return;
          }
          const scale = Math.min(1, maxDimension / Math.max(width, height));
          const targetW = Math.max(1, Math.round(width * scale));
          const targetH = Math.max(1, Math.round(height * scale));
          const canvas = document.createElement("canvas");
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(rawDataUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, targetW, targetH);
          const webp = canvas.toDataURL("image/webp", quality);
          if (webp.startsWith("data:image/webp")) {
            resolve(webp);
          } else {
            resolve(canvas.toDataURL("image/jpeg", quality));
          }
        } catch {
          resolve(rawDataUrl);
        }
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}
