import { LogOut, Plus, Settings, Shield, Swords, Trophy, UserRound, Users, WifiOff } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/ui/misc";
import { MatchScoreCard } from "@/features/admin/match-score-card";
import { safeLoad } from "@/features/admin/server/safe";
import { AdminHeader, List, Notice, SectionTitle } from "@/features/admin/ui/layout";
import { buttonClasses } from "@/components/ui/button";
import { requireAdminPage } from "@/server/auth";
import { loadPublicLive } from "@/server/public/loaders";
import { logoutAction } from "@/server/actions/auth";

export const metadata: Metadata = { title: "Admin" };

function QuickLink({ href, icon, label }: { href: string; icon: ReactNode; label: string }) {
  return (
    <Link
      href={href}
      className="flex min-h-16 items-center gap-3 rounded-2xl border border-border bg-surface px-3.5 font-semibold shadow-card transition hover:bg-surface-muted active:scale-[0.98] [&_svg]:size-5"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary-soft-foreground">{icon}</span>
      <span className="min-w-0 leading-tight">{label}</span>
    </Link>
  );
}

export default async function AdminHome() {
  const admin = await requireAdminPage("/admin");
  const data = await safeLoad("live matches", loadPublicLive);
  const live = data?.live ?? [];
  // Timed matches first (in time order); matches without a time after them.
  const upcoming = [...(data?.upcoming ?? [])].sort(
    (a, b) => (a.scheduledAt ? 0 : 1) - (b.scheduledAt ? 0 : 1) || (a.scheduledAt ?? "").localeCompare(b.scheduledAt ?? ""),
  );

  return (
    <>
      <AdminHeader title={`Hi, ${admin.username}`} subtitle="Pick a match and tap Score." />

      {!data && (
        <Notice icon={<WifiOff />} className="mb-4">
          Couldn&apos;t load the matches. Check your signal and pull down to refresh.
        </Notice>
      )}

      {live.length > 0 && (
        <>
          <SectionTitle className="mt-0">Live now</SectionTitle>
          <List className="gap-3">
            {live.map((m) => (
              <MatchScoreCard key={m.id} match={m} />
            ))}
          </List>
        </>
      )}

      <SectionTitle className={live.length ? undefined : "mt-0"}>Next matches</SectionTitle>
      {upcoming.length > 0 ? (
        <List className="gap-3">
          {upcoming.map((m) => (
            <MatchScoreCard key={m.id} match={m} />
          ))}
        </List>
      ) : (
        <EmptyState
          icon={<Swords />}
          title={live.length ? "No other matches waiting" : "No matches waiting to be scored"}
          description="Open a tournament to add matches, or start a friendly match."
          action={
            <Link href="/admin/tournaments" className={buttonClasses("primary", "lg")}>
              <Trophy className="size-5" />
              Open tournaments
            </Link>
          }
        />
      )}

      <SectionTitle>Manage</SectionTitle>
      <div className="grid grid-cols-2 gap-2">
        <QuickLink href="/admin/tournaments" icon={<Trophy />} label="Tournaments" />
        <QuickLink href="/admin/teams" icon={<Shield />} label="Teams" />
        <QuickLink href="/admin/users" icon={<Users />} label="Admins" />
        <QuickLink href="/admin/settings" icon={<Settings />} label="Settings" />
        <div className="col-span-2">
          <QuickLink href="/admin/matches/new" icon={<Plus />} label="Add friendly match" />
        </div>
      </div>

      <div className="mt-6 flex items-center gap-1 border-t border-border pt-3 text-[15px] text-muted-foreground">
        <Link href="/admin/account" className="-ml-2 inline-flex h-12 min-w-0 items-center gap-1.5 rounded-xl px-2 hover:bg-surface-muted hover:text-foreground">
          <UserRound className="size-4 shrink-0" />
          <span className="truncate">
            Signed in as <strong className="font-semibold text-foreground">{admin.username}</strong>
          </span>
        </Link>
        <form action={logoutAction} className="ml-auto">
          <button type="submit" className="inline-flex h-12 items-center gap-1.5 rounded-xl px-3 font-medium hover:bg-surface-muted hover:text-foreground">
            <LogOut className="size-4" />
            Log out
          </button>
        </form>
      </div>
    </>
  );
}
