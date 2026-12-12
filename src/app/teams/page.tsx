import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { TeamLogo } from "@/features/public/ui/team-logo";
import { listPublicTeams } from "@/server/public/loaders";

export const metadata: Metadata = { title: "Teams" };

export default async function TeamsPage() {
  const teams = await listPublicTeams();
  return (
    <div className="mx-auto max-w-xl">
      <h1 className="mb-4 text-2xl font-extrabold tracking-tight">Teams</h1>
      {teams.length ? (
        <ul className="grid grid-cols-2 gap-3">
          {teams.map((t) => (
            <li key={t.id}>
              <Link href={`/teams/${t.id}`} className="flex h-full flex-col items-center gap-2 rounded-3xl border border-border bg-surface p-4 text-center shadow-card transition active:scale-[0.98]">
                <TeamLogo team={t} size="lg" />
                <span className="text-base leading-tight font-bold">{t.name}</span>
                <span className="flex items-center text-xs text-muted-foreground">
                  {t.playerCount} players <ChevronRight className="size-3.5" aria-hidden />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-3xl border-2 border-dashed border-border p-8 text-center text-muted-foreground">Teams will appear here soon.</p>
      )}
    </div>
  );
}
