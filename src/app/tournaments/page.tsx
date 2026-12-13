import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { buttonClasses } from "@/components/ui/button";
import { TournamentTile } from "@/features/home/home-dashboard";
import { getSession } from "@/server/auth";
import { listPublicTournaments } from "@/server/public/loaders";

export const metadata: Metadata = { title: "Leagues" };

export default async function TournamentsPage() {
  const [tournaments, session] = await Promise.all([listPublicTournaments(), getSession()]);
  return (
    <div className="mx-auto max-w-xl">
      <div className="mb-4 flex items-center gap-3">
        <h1 className="flex-1 text-2xl font-extrabold tracking-tight">Leagues</h1>
        {session && (
          <Link href="/admin/tournaments/new" className={buttonClasses("primary", "md", "h-12")}>
            <Plus className="size-5" />
            New tournament
          </Link>
        )}
      </div>
      {tournaments.length ? (
        <div className="space-y-3">
          {tournaments.map((t) => (
            <TournamentTile key={t.id} t={t} />
          ))}
        </div>
      ) : (
        <p className="rounded-3xl border-2 border-dashed border-border p-8 text-center text-muted-foreground">Leagues will appear here soon.</p>
      )}
    </div>
  );
}
