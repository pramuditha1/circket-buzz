import { Plus, Trophy } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { buttonClasses } from "@/components/ui/button";
import { EmptyState, Pill } from "@/components/ui/misc";
import { plural } from "@/features/admin/ui/format";
import { AdminHeader, List, RowLink, StickyAction } from "@/features/admin/ui/layout";
import { cn } from "@/lib/utils";
import { requireAdminPage } from "@/server/auth";
import { listTournaments } from "@/server/services/tournaments";

export const metadata: Metadata = { title: "Tournaments" };

const STATUS = {
  draft: { label: "Not started", cls: "" },
  live: { label: "Playing", cls: "bg-primary-soft text-primary-soft-foreground" },
  completed: { label: "Finished", cls: "" },
} as const;

export default async function AdminTournamentsPage() {
  await requireAdminPage("/admin/tournaments");
  const tournaments = await listTournaments();
  return (
    <>
      <AdminHeader back={{ href: "/admin", label: "Admin" }} title="Tournaments" subtitle="Tap a tournament to add matches." />
      {tournaments.length === 0 ? (
        <EmptyState
          icon={<Trophy />}
          title="No tournaments yet"
          description="Create one, pick the teams, then add the matches."
          action={
            <Link href="/admin/tournaments/new" className={buttonClasses("primary", "lg")}>
              <Plus className="size-5" />
              New tournament
            </Link>
          }
        />
      ) : (
        <>
          <List>
            {tournaments.map((t) => (
              <li key={t.id}>
                <RowLink href={`/admin/tournaments/${t.id}`}>
                  <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary-soft-foreground">
                    <Trophy className="size-6" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[17px] font-semibold">{t.name}</p>
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                      <span>
                        {plural(t.teamCount, "team")} · {plural(t.matchCount, "match", "matches")}
                      </span>
                      {t.liveCount > 0 ? (
                        <Pill className="bg-accent text-white dark:text-black">{t.liveCount} live</Pill>
                      ) : (
                        <Pill className={cn(STATUS[t.status].cls)}>{STATUS[t.status].label}</Pill>
                      )}
                    </p>
                  </div>
                </RowLink>
              </li>
            ))}
          </List>
          <StickyAction>
            <Link href="/admin/tournaments/new" className={buttonClasses("primary", "lg")}>
              <Plus className="size-5" />
              New tournament
            </Link>
          </StickyAction>
        </>
      )}
    </>
  );
}
