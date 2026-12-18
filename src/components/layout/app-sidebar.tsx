import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { UserMenu } from "@/components/layout/user-menu";
import type { CurrentStaff } from "@/hooks/use-current-staff";
import { assetUrl } from "@/lib/desktop-bridge";
import { type AppRole, visibleNav } from "@/lib/navigation";
import { APP_NAME } from "@/lib/seo";
import { getStoreProfileSettings } from "@/lib/store-profile";

export function AppSidebar({
  roles,
  staff,
}: {
  roles: AppRole[];
  staff: CurrentStaff | null | undefined;
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { isMobile, setOpenMobile } = useSidebar();
  const groups = visibleNav(roles);
  const [storeName, setStoreName] = useState(() => getStoreProfileSettings().storeName);

  useEffect(() => {
    const onUpdate = () => setStoreName(getStoreProfileSettings().storeName);
    window.addEventListener("liv:store-profile-updated", onUpdate);
    return () => window.removeEventListener("liv:store-profile-updated", onUpdate);
  }, []);

  return (
    <Sidebar side="right" collapsible="icon" className="border-sidebar-border">
      <SidebarHeader className="h-header justify-center border-b border-sidebar-border px-3">
        <Link to="/dashboard" className="flex items-center gap-2.5 overflow-hidden">
          <img
            src={assetUrl("livcashier-icon.png")}
            alt={APP_NAME}
            className="size-10 shrink-0 rounded-xl object-contain"
          />
          <span className="flex min-w-0 flex-col leading-tight group-data-[collapsible=icon]:hidden">
            <span dir="ltr" className="truncate text-start text-heading">
              {APP_NAME}
            </span>
            <span className="truncate text-[0.6875rem] text-muted-foreground">
              {storeName && storeName !== APP_NAME ? storeName : "إدارة المتجر ونقطة البيع"}
            </span>
          </span>
        </Link>
      </SidebarHeader>

      <SidebarContent className="no-scrollbar gap-0 py-2">
        {groups.map((group) => (
          <SidebarGroup key={group.label} className="py-1.5">
            <SidebarGroupLabel className="text-overline text-muted-foreground/80">
              {group.label}
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => {
                  const active = pathname === item.to || pathname.startsWith(`${item.to}/`);
                  return (
                    <SidebarMenuItem key={item.to}>
                      <SidebarMenuButton asChild isActive={active} tooltip={item.label}>
                        <Link
                          to={item.to}
                          onClick={() => isMobile && setOpenMobile(false)}
                          className="relative transition-colors data-[active=true]:bg-blue-500/15 data-[active=true]:text-blue-600 dark:data-[active=true]:bg-blue-500/20 dark:data-[active=true]:text-blue-400 data-[active=true]:font-bold data-[active=true]:before:absolute data-[active=true]:before:inset-y-2 data-[active=true]:before:start-0 data-[active=true]:before:w-[3px] data-[active=true]:before:rounded-full data-[active=true]:before:bg-blue-500 group-data-[collapsible=icon]:before:hidden"
                        >
                          <item.icon aria-hidden />
                          <span className="group-data-[collapsible=icon]:hidden">{item.label}</span>
                          {item.shortcut && (
                            <kbd className="ms-auto rounded border border-sidebar-border px-1 font-sans text-[0.625rem] font-semibold text-muted-foreground group-data-[collapsible=icon]:hidden">
                              {item.shortcut}
                            </kbd>
                          )}
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter className="gap-3 p-3 group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-2">
        <ThemeToggle />
        <div className="h-px w-full bg-sidebar-border" />
        <UserMenu staff={staff} inSidebar />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
