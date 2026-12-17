/**
 * Per-section snapshot backup & undo manager.
 * Allows each section (products, inventory, reports) to independently:
 * 1. Save a backup snapshot before any reset or major edit.
 * 2. Restore ("تراجع / استعادة") the last saved state of THAT section only.
 * 3. Export a JSON backup copy of the section's data if desired.
 */

export type SectionKey = "products" | "inventory" | "reports";

export interface SectionSnapshot<T = unknown> {
  section: SectionKey;
  label: string;
  savedAt: string;
  data: T;
}

const PREFIX = "liv:section-snapshot:";

export function saveSectionSnapshot<T>(
  section: SectionKey,
  label: string,
  data: T,
): SectionSnapshot<T> {
  const snapshot: SectionSnapshot<T> = {
    section,
    label,
    savedAt: new Date().toISOString(),
    data,
  };
  if (typeof window !== "undefined") {
    try {
      sessionStorage.setItem(`${PREFIX}${section}`, JSON.stringify(snapshot));
    } catch {
      // ignore quota errors
    }
  }
  return snapshot;
}

export function getSectionSnapshot<T = unknown>(section: SectionKey): SectionSnapshot<T> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(`${PREFIX}${section}`);
    if (!raw) return null;
    return JSON.parse(raw) as SectionSnapshot<T>;
  } catch {
    return null;
  }
}

export function clearSectionSnapshot(section: SectionKey): void {
  if (typeof window === "undefined") return;
  sessionStorage.removeItem(`${PREFIX}${section}`);
}

export function downloadJsonBackup(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// Clean up any legacy persisted undo snapshots from previous versions
if (typeof window !== "undefined") {
  try {
    for (const s of ["products", "inventory", "reports"]) {
      localStorage.removeItem(`${PREFIX}${s}`);
    }
  } catch {
    // ignore
  }
}
