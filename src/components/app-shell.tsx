"use client";

import { ChartColumn, House, LayoutDashboard, LogIn, LogOut, Settings, Shield, Trophy, UserCog, Users, type LucideIcon } from "lucide-react";
import { logoutAction } from "@/server/actions/auth";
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

const GUEST_NAV: NavItem[] = [
  { href: "/", label: "Home", Icon: House },
  { href: "/tournaments", label: "Tournaments", short: "Leagues", Icon: Trophy },
  { href: "/teams", label: "Teams", Icon: Shield },
  { href: "/stats", label: "Stats", Icon: ChartColumn },
];

const ADMIN_NAV: NavItem[] = [
  { href: "/admin", label: "Admin home", short: "Admin", Icon: LayoutDashboard },
  { href: "/admin/teams", label: "Teams", Icon: Shield },
  { href: "/admin/tournaments", label: "Tournaments", short: "Leagues", Icon: Trophy },
  { href: "/admin/users", label: "Users", Icon: Users },
  { href: "/admin/settings", label: "Settings", Icon: Settings },
];

function isActive(pathname: string, href: string) {
  const p = pathname.replace(/\/+$/, "") || "/";
  if (href === "/" || href === "/admin") return p === href;
  return p === href || p.startsWith(`${href}/`);
}

export function Logo({ compact }: { compact?: boolean }) {
  return (
    <Link href="/" className="flex min-h-12 items-center gap-2.5 rounded-xl" aria-label="SR Cricket home">
      <span className="grid size-10 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
        <StumpsIcon size={22} strokeWidth={2.4} />
      </span>
      {!compact && (
        <span className="leading-tight">
          <span className="block text-lg font-extrabold tracking-tight">SR Cricket</span>
          <span className="block text-[11px] font-medium text-muted-foreground">Live scores and stats</span>
        </span>
      )}
    </Link>
  );
}

export interface AppShellProps {
  children: ReactNode;
  /** From the root layout's getSession() (JWT only). */
  isAdmin?: boolean;
  username?: string | null;
}

const linkBase = "flex h-12 items-center gap-3 rounded-xl px-3 font-medium transition";
const linkIdle = "text-muted-foreground hover:bg-surface-muted hover:text-foreground";
const linkActive = "bg-primary-soft text-primary-soft-foreground";

function LogoutButton({ className, iconOnly }: { className?: string; iconOnly?: boolean }) {
  return (
    <form action={logoutAction}>
      <button type="submit" className={className} aria-label="Log out">
        <LogOut className="size-5" />
        {!iconOnly && "Log out"}
      </button>
    </form>
  );
}

export function AppShell({ children, isAdmin = false, username = null }: AppShellProps) {
  const pathname = usePathname();
  const inAdmin = pathname === "/admin" || pathname.startsWith("/admin/");
  const nav = isAdmin && inAdmin ? ADMIN_NAV : GUEST_NAV;
  const switchLink: NavItem = isAdmin
    ? inAdmin
      ? { href: "/", label: "Guest view", short: "View", Icon: House }
      : { href: "/admin", label: "Admin", Icon: UserCog }
    : { href: "/login", label: "Log in", Icon: LogIn };
  const mobileTabs = [...nav.slice(0, 4), switchLink];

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
          {[...nav, switchLink].map(({ href, label, Icon }) => {
            const active = isActive(pathname, href.split("?")[0]);
            return (
              <Link key={href} href={href} aria-current={active ? "page" : undefined} className={cn(linkBase, active ? linkActive : linkIdle)}>
                <Icon className="size-5" />
                {label}
              </Link>
            );
          })}
        </nav>
        {isAdmin && (
          <div className="flex flex-col gap-1 border-t border-border pt-3">
            <Link href="/admin/account" className={cn(linkBase, linkIdle)}>
              <UserCog className="size-5" />
              {username ?? "My account"}
            </Link>
            <LogoutButton className={cn(linkBase, linkIdle, "w-full")} />
          </div>
        )}
      </aside>

      {/* Mobile header */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-border bg-surface/90 px-4 py-2 backdrop-blur md:hidden">
        <Logo />
        {isAdmin && (
          <div className="flex gap-1">
            <Link
              href="/admin/account"
              aria-label="My account"
              className="grid size-12 place-items-center rounded-xl text-muted-foreground hover:bg-surface-muted"
            >
              <UserCog className="size-5" />
            </Link>
            <LogoutButton iconOnly className="grid size-12 place-items-center rounded-xl text-muted-foreground hover:bg-surface-muted" />
          </div>
        )}
      </header>

      <main id="main" className="md:pl-64">
        <div className="mx-auto max-w-6xl px-4 pt-6 pb-28 sm:px-6 md:px-10 md:pt-10 md:pb-12">{children}</div>
      </main>

      {/* Mobile bottom tabs */}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      >
        {mobileTabs.map(({ href, label, short, Icon }) => {
          const active = isActive(pathname, href.split("?")[0]);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn("flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium", active ? "text-primary" : "text-muted-foreground")}
            >
              <span className={cn("grid h-8 w-14 place-items-center rounded-full transition", active && "bg-primary-soft text-primary-soft-foreground")}>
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
