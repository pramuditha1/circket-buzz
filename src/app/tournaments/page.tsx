import type { Metadata } from "next";
import { TournamentTile } from "@/features/home/home-dashboard";
import { listPublicTournaments } from "@/server/public/loaders";

export const metadata: Metadata = { title: "Leagues" };

export default async function TournamentsPage() {
  const tournaments = await listPublicTournaments();
  return (
    <div className="mx-auto max-w-xl">
      <h1 className="mb-4 text-2xl font-extrabold tracking-tight">Leagues</h1>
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
