import { queryOptions, useQuery } from "@tanstack/react-query";

import { getStoredMockUser } from "@/lib/mock-auth";
import { shouldUseSupabase } from "@/lib/runtime-mode";
import { supabase } from "@/integrations/supabase/client";
import type { AppRole } from "@/lib/navigation";

export interface CurrentStaff {
  id: string;
  email: string;
  fullName: string;
  roles: AppRole[];
}

export function getMockCurrentStaff(): CurrentStaff | null {
  const mockUser = getStoredMockUser();
  if (!mockUser) return null;
  // المالك يمتلك كامل صلاحيات النظام (مالك + مدير + كاشير)
  const roles: AppRole[] =
    mockUser.role === "admin"
      ? ["admin", "manager", "cashier"]
      : mockUser.role === "manager"
        ? ["manager", "cashier"]
        : ["cashier"];
  return {
    id: mockUser.id,
    email: mockUser.email,
    fullName: mockUser.fullName,
    roles,
  };
}

export const currentStaffQuery = queryOptions({
  queryKey: ["current-staff"],
  initialData: () => getMockCurrentStaff() ?? undefined,
  initialDataUpdatedAt: () => (getStoredMockUser() ? Date.now() : 0),
  queryFn: async (): Promise<CurrentStaff | null> => {
    const mockStaff = getMockCurrentStaff();
    if (mockStaff) return mockStaff;
    if (!shouldUseSupabase()) return null;

    const { data: userData } = await supabase.auth.getUser();
    const user = userData.user;
    if (!user) return null;

    const [{ data: profile }, { data: roleRows }] = await Promise.all([
      supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
      supabase.from("user_roles").select("role").eq("user_id", user.id),
    ]);

    return {
      id: user.id,
      email: user.email ?? "",
      fullName: profile?.full_name || user.email?.split("@")[0] || "موظف",
      roles: (roleRows ?? []).map((r) => r.role as AppRole),
    };
  },
  staleTime: 5 * 60 * 1000,
});

export function useCurrentStaff() {
  return useQuery(currentStaffQuery);
}
