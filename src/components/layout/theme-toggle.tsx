import { Moon, Sun } from "lucide-react";

import { useAppTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

/**
 * Pill-shaped Light/Dark theme switcher matching the sidebar footer design.
 * Automatically switches between horizontal (expanded) and vertical (collapsed icon sidebar).
 */
export function ThemeToggle() {
  const [theme, setTheme] = useAppTheme();
  const isDark = theme === "dark";

  return (
    <>
      {/* Expanded sidebar: horizontal pill toggle */}
      <div
        role="group"
        aria-label="اختيار مظهر التطبيق"
        className="flex w-full items-center rounded-full bg-surface-subtle p-1 border border-border/60 group-data-[collapsible=icon]:hidden"
      >
        <button
          type="button"
          onClick={() => setTheme("light")}
          aria-pressed={!isDark}
          title="الوضع النهاري"
          className={cn(
            "flex h-9 flex-1 items-center justify-center rounded-full transition-all duration-150 cursor-pointer",
            !isDark
              ? "bg-surface text-foreground shadow-sm border border-border/50"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Sun className="size-4.5" strokeWidth={2} />
        </button>
        <button
          type="button"
          onClick={() => setTheme("dark")}
          aria-pressed={isDark}
          title="الوضع الليلي"
          className={cn(
            "flex h-9 flex-1 items-center justify-center rounded-full transition-all duration-150 cursor-pointer",
            isDark
              ? "bg-white text-[#0A0A0C] shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Moon className="size-4.5" strokeWidth={2} />
        </button>
      </div>

      {/* Collapsed sidebar: vertical pill toggle */}
      <div
        role="group"
        aria-label="اختيار مظهر التطبيق"
        className="hidden flex-col items-center gap-1 rounded-full bg-surface-subtle p-1 border border-border/60 group-data-[collapsible=icon]:flex"
      >
        <button
          type="button"
          onClick={() => setTheme("light")}
          aria-pressed={!isDark}
          title="الوضع النهاري"
          className={cn(
            "flex size-8 items-center justify-center rounded-full transition-all duration-150 cursor-pointer",
            !isDark
              ? "bg-surface text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Sun className="size-4" strokeWidth={2} />
        </button>
        <button
          type="button"
          onClick={() => setTheme("dark")}
          aria-pressed={isDark}
          title="الوضع الليلي"
          className={cn(
            "flex size-8 items-center justify-center rounded-full transition-all duration-150 cursor-pointer",
            isDark
              ? "bg-white text-[#0A0A0C] shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Moon className="size-4" strokeWidth={2} />
        </button>
      </div>
    </>
  );
}
