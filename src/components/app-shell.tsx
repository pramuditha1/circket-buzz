"use client";

import { ChartColumn, House, Settings, Shield, Swords, Trophy, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { StumpsIcon } from "@/components/cricket-icons";
import { ThemeSync } from "@/components/theme";
import { cn } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  short?: string;
  Icon: LucideIcon;
}

const NAV: NavItem[] = [
  { href: "/", label: "Home", Icon: House },
  { href: "/tournaments", label: "Tournaments", short: "Cups", Icon: Trophy },
  { href: "/matches", label: "Matches", Icon: Swords },
  { href: "/teams", label: "Teams", Icon: Shield },
  { href: "/players", label: "Players", Icon: Users },
  { href: "/stats", label: "Stats", Icon: ChartColumn },
  { href: "/settings", label: "Settings", Icon: Settings },
];

/** Mobile bottom bar; Players and Settings live in the mobile header. */
const MOBILE_TABS = NAV.filter((n) => ["/", "/tournaments", "/matches", "/teams", "/stats"].includes(n.href));

function isActive(pathname: string, href: string) {
  const p = pathname.replace(/\/+$/, "") || "/";
  return href === "/" ? p === "/" : p === href || p.startsWith(`${href}/`);
}

export function Logo({ compact }: { compact?: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-2.5 rounded-xl" aria-label="Crease home">
      <span className="grid size-10 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
        <StumpsIcon size={22} strokeWidth={2.4} />
      </span>
      {!compact && (
        <span className="leading-tight">
          <span className="block text-lg font-extrabold tracking-tight">Crease</span>
          <span className="block text-[11px] font-medium text-muted-foreground">Cricket tournament manager</span>
        </span>
      )}
    </Link>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="min-h-dvh">
      <ThemeSync />
      <a
        href="#main"
        className="sr-only z-[60] rounded-lg bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>

      {/* Desktop / tablet side rail */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-border bg-surface px-4 py-6 md:flex">
        <div className="px-2">
          <Logo />
        </div>
        <nav aria-label="Main" className="mt-8 flex flex-1 flex-col gap-1">
          {NAV.map(({ href, label, Icon }) => {
            const active = isActive(pathname, href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-12 items-center gap-3 rounded-xl px-3 font-medium transition",
                  active
                    ? "bg-primary-soft text-primary-soft-foreground"
                    : "text-muted-foreground hover:bg-surface-muted hover:text-foreground",
                )}
              >
                <Icon className="size-5" />
                {label}
              </Link>
            );
          })}
        </nav>
        <p className="px-3 text-xs text-muted-foreground">Data is saved in your PostgreSQL database.</p>
      </aside>

      {/* Mobile header */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-border bg-surface/90 px-4 py-2.5 backdrop-blur md:hidden">
        <Logo />
        <div className="flex gap-1">
        <Link
          href="/players"
          aria-label="Players"
          aria-current={isActive(pathname, "/players") ? "page" : undefined}
          className="grid size-11 place-items-center rounded-xl text-muted-foreground hover:bg-surface-muted aria-[current=page]:bg-primary-soft aria-[current=page]:text-primary-soft-foreground"
        >
          <Users className="size-5" />
        </Link>
        <Link
          href="/settings"
          aria-label="Settings"
          aria-current={isActive(pathname, "/settings") ? "page" : undefined}
          className="grid size-11 place-items-center rounded-xl text-muted-foreground hover:bg-surface-muted aria-[current=page]:bg-primary-soft aria-[current=page]:text-primary-soft-foreground"
        >
          <Settings className="size-5" />
        </Link>
        </div>
      </header>

      <main id="main" className="md:pl-64">
        <div className="mx-auto max-w-6xl px-4 pt-6 pb-28 sm:px-6 md:px-10 md:pt-10 md:pb-12">{children}</div>
      </main>

      {/* Mobile bottom tabs */}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      >
        {MOBILE_TABS.map(({ href, label, short, Icon }) => {
          const active = isActive(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium",
                active ? "text-primary" : "text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "grid h-8 w-14 place-items-center rounded-full transition",
                  active && "bg-primary-soft text-primary-soft-foreground",
                )}
              >
                <Icon className="size-5" />
              </span>
              {short ?? label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
