import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ChevronDown, LogOut, MoreHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { CurrentStaff } from "@/hooks/use-current-staff";
import { supabase } from "@/integrations/supabase/client";
import { shouldUseSupabase } from "@/lib/runtime-mode";
import { logoutMock } from "@/lib/mock-auth";
import { ROLE_LABELS, primaryRole } from "@/lib/navigation";
import { getStoredStaffList } from "@/lib/permissions";
import { heldSalesQuery } from "@/lib/pos-data";
import { getStaffProfileExtra } from "@/lib/profiles-media";

function initials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0])
      .join("")
      .toUpperCase() || "م"
  );
}

export function UserMenu({
  staff,
  inSidebar = false,
}: {
  staff: CurrentStaff | null | undefined;
  inSidebar?: boolean;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const role = staff ? primaryRole(staff.roles) : undefined;
  const [, setTick] = useState(0);

  useEffect(() => {
    const onUpdate = () => setTick((t) => t + 1);
    window.addEventListener("liv:staff-profile-updated", onUpdate);
    return () => window.removeEventListener("liv:staff-profile-updated", onUpdate);
  }, []);

  const matchedStaff = staff
    ? getStoredStaffList().find(
        (s) => s.id === staff.id || s.email === staff.email || (role && s.role === role),
      )
    : undefined;
  const avatarUrl =
    (staff ? getStaffProfileExtra(staff.id).avatarDataUrl : undefined) ||
    (matchedStaff ? getStaffProfileExtra(matchedStaff.id).avatarDataUrl : undefined);

  async function handleSignOut() {
    try {
      const held = await queryClient.ensureQueryData(heldSalesQuery);
      if (held.length > 0) {
        toast.error(
          `لا يمكن إغلاق النظام قبل اتخاذ إجراء للفواتير المعلقة (${held.length}) في نقطة البيع`,
        );
        void navigate({ to: "/pos" });
        return;
      }
    } catch {
      // allow sign-out if held-sales cannot be queried
    }
    logoutMock();
    await queryClient.cancelQueries();
    queryClient.clear();
    if (shouldUseSupabase()) {
      try {
        await supabase.auth.signOut();
      } catch {
        // ignore
      }
    }
    void navigate({ to: "/auth", replace: true });
  }

  return (
    <DropdownMenu dir="rtl" modal={false}>
      <DropdownMenuTrigger
        className={
          inSidebar
            ? "flex w-full items-center gap-2.5 rounded-xl p-1.5 transition-colors hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-0.5 cursor-pointer"
            : "flex items-center gap-2 rounded-xl p-1 pe-2 transition-colors hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
        }
      >
        <Avatar
          className={
            inSidebar
              ? "size-9 shrink-0 rounded-full border border-border"
              : "size-9 rounded-lg border border-border"
          }
        >
          {avatarUrl && (
            <AvatarImage
              src={avatarUrl}
              alt={staff?.fullName ?? ""}
              className={inSidebar ? "rounded-full object-cover" : "rounded-lg object-cover"}
            />
          )}
          <AvatarFallback
            className={
              inSidebar
                ? "rounded-full bg-primary-soft text-sm font-bold text-primary"
                : "rounded-lg bg-primary-soft text-sm font-bold text-primary"
            }
          >
            {initials(staff?.fullName ?? "")}
          </AvatarFallback>
        </Avatar>
        <span
          className={
            inSidebar
              ? "flex min-w-0 flex-1 flex-col text-start leading-tight group-data-[collapsible=icon]:hidden"
              : "hidden min-w-0 flex-col text-start leading-tight md:flex"
          }
        >
          <span className="truncate text-sm font-semibold text-foreground">
            {staff?.fullName ?? "…"}
          </span>
          <span className="text-[0.6875rem] text-muted-foreground">
            {role ? ROLE_LABELS[role] : ""}
          </span>
        </span>
        {inSidebar ? (
          <MoreHorizontal
            className="size-4 shrink-0 text-muted-foreground group-data-[collapsible=icon]:hidden"
            aria-hidden
          />
        ) : (
          <ChevronDown className="hidden size-4 text-muted-foreground md:block" aria-hidden />
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        side={inSidebar ? "top" : "bottom"}
        className="w-64 rounded-xl p-1.5"
      >
        <DropdownMenuLabel className="flex flex-col gap-1 font-normal">
          <span className="truncate text-sm font-semibold">{staff?.fullName}</span>
          <span dir="ltr" className="truncate text-end text-xs text-muted-foreground">
            {staff?.email}
          </span>
          {role && (
            <Badge variant="primary" className="mt-1 w-fit">
              {ROLE_LABELS[role]}
            </Badge>
          )}
        </DropdownMenuLabel>

        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => void handleSignOut()}
          className="gap-2 rounded-lg py-2 text-destructive focus:bg-destructive-soft focus:text-destructive cursor-pointer"
        >
          <LogOut className="size-4" />
          تسجيل الخروج
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
