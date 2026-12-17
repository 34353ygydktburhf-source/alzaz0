import { useQuery } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  Calculator,
  Globe,
  MessageCircle,
  Search,
  Send,
  Share2,
  ShoppingCart,
  Star,
} from "lucide-react";
import { useEffect, useState } from "react";

import { toggleGlobalCalculator } from "@/components/app/floating-calculator";
import { OPEN_DRAWER_EVENT } from "@/components/layout/command-palette";
import { CashDrawerDialog, CashDrawerIndicator } from "@/components/pos/cash-drawer-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarTrigger } from "@/components/ui/sidebar";
import type { CurrentStaff } from "@/hooks/use-current-staff";
import { findNavItem } from "@/lib/navigation";
import { openShiftQuery } from "@/lib/pos-data";
import { openSocialPlatform, SOCIAL_PLATFORMS } from "@/lib/social-links";

interface AppHeaderProps {
  staff: CurrentStaff | null | undefined;
  onOpenSearch: () => void;
}

export function AppHeader({ staff, onOpenSearch }: AppHeaderProps) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const current = findNavItem(pathname);
  const onPos = pathname.startsWith("/pos");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { data: shift } = useQuery(openShiftQuery);

  useEffect(() => {
    const handleOpenDrawer = () => setDrawerOpen(true);
    window.addEventListener(OPEN_DRAWER_EVENT, handleOpenDrawer);
    return () => window.removeEventListener(OPEN_DRAWER_EVENT, handleOpenDrawer);
  }, []);

  return (
    <header className="sticky top-0 z-20 flex h-header shrink-0 items-center gap-2 border-b border-border bg-surface/95 px-3 backdrop-blur-sm md:gap-3 md:px-6">
      <SidebarTrigger className="size-10 [&_svg]:size-5" />
      <div className="min-w-0 flex-1 md:flex-none">
        <p className="truncate text-heading">{current?.label ?? ""}</p>
      </div>

      <button
        type="button"
        onClick={onOpenSearch}
        className="mx-auto hidden h-10 w-full max-w-lg items-center gap-2 rounded-xl border border-input bg-surface-subtle px-3.5 text-xs text-muted-foreground transition-all hover:border-primary/50 hover:bg-surface hover:text-foreground md:flex shadow-2xs group"
      >
        <Search
          className="size-4 text-muted-foreground group-hover:text-primary transition-colors"
          aria-hidden
        />
        <span className="flex-1 text-start truncate font-medium">
          {onPos
            ? "ابحث باسم المنتج، الباركود، الشاشات، أو الإعدادات…"
            : "ابحث عن شاشة، أمر سريع، أو منتج…"}
        </span>
        <div className="flex items-center gap-1">
          <kbd
            dir="ltr"
            className="rounded-md border border-border bg-surface px-1.5 py-0.5 font-sans text-[0.6875rem] font-bold text-foreground"
          >
            {onPos ? "F3" : "Ctrl K"}
          </kbd>
        </div>
      </button>

      <div className="flex items-center gap-1.5 md:gap-2">
        {/* Cash Drawer live indicator (shown whenever a shift is active) */}
        {shift && <CashDrawerIndicator onOpenDrawerDetails={() => setDrawerOpen(true)} />}

        {/* Global Calculator quick toggle button */}
        <Button
          variant="ghost"
          size="icon"
          onClick={() => toggleGlobalCalculator()}
          title="آلة حاسبة ذكية شفافة (Alt + C)"
          className="size-9 text-muted-foreground hover:text-primary hover:bg-primary-soft transition"
        >
          <Calculator className="size-4.5" />
        </Button>

        {/* Social Media Quick Launcher (WhatsApp & Telegram prioritized) */}
        <DropdownMenu dir="rtl">
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              title="التواصل الاجتماعي (واتساب، تليجرام، فيسبوك، إنستجرام)"
              className="size-9 text-muted-foreground hover:text-primary hover:bg-primary-soft transition"
            >
              <Share2 className="size-4.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60 rounded-xl p-1.5">
            <DropdownMenuLabel className="text-xs font-bold text-muted-foreground px-2 py-1">
              منصات التواصل السريعة
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {SOCIAL_PLATFORMS.map((p) => {
              const Icon = p.id === "whatsapp" ? MessageCircle : p.id === "telegram" ? Send : Globe;
              return (
                <DropdownMenuItem
                  key={p.id}
                  onSelect={() => openSocialPlatform(p.id)}
                  className="flex items-center justify-between rounded-lg py-2 px-2.5 cursor-pointer text-xs"
                >
                  <div className="flex items-center gap-2">
                    <Icon className={`size-4 ${p.colorClass}`} />
                    <span className="font-semibold text-foreground">{p.label}</span>
                  </div>
                  {p.favorite && (
                    <Badge variant="secondary" className="gap-0.5 text-[10px] py-0 px-1.5">
                      <Star className="size-2.5 text-amber-500 fill-amber-500" />
                      مفضل
                    </Badge>
                  )}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>

        <Button
          variant="ghost"
          size="icon"
          className="md:hidden"
          onClick={onOpenSearch}
          aria-label="بحث"
        >
          <Search />
        </Button>
        {!onPos && (
          <Button asChild className="hidden sm:inline-flex">
            <Link to="/pos">
              <ShoppingCart />
              بيع جديد
            </Link>
          </Button>
        )}
      </div>

      {shift && <CashDrawerDialog open={drawerOpen} onOpenChange={setDrawerOpen} shift={shift} />}
    </header>
  );
}
