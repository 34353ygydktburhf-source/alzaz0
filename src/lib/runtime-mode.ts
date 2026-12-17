import { isDesktopApp } from "@/lib/desktop-bridge";
import { getStoredMockUser } from "@/lib/mock-auth";

/**
 * Single source of truth for whether the app is running in local/offline mode
 * (Windows Tauri desktop app or a local mock-auth browser session).
 */
export function isLocalMode(): boolean {
  return isDesktopApp() || Boolean(getStoredMockUser());
}

/**
 * Returns true only when the app should talk to the Supabase cloud backend.
 * Desktop builds never touch Supabase even if env variables are absent.
 */
export function shouldUseSupabase(): boolean {
  return !isLocalMode();
}
