import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { safeLoad } from "@/features/admin/server/safe";
import { TournamentManager } from "@/features/tournaments/tournament-manager";
import { requireAdminPage } from "@/server/auth";
import { listFixtures } from "@/server/services/matches";
import { loadPublicTournament } from "@/server/public/loaders";
import { listTeams } from "@/server/services/teams";
import { getTournament } from "@/server/services/tournaments";

export const metadata: Metadata = { title: "Tournament" };

export default async function AdminTournamentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireAdminPage(`/admin/tournaments/${id}`);
  const [tournament, teams, fixtures, pub] = await Promise.all([
    getTournament(id),
    listTeams(),
    listFixtures({ tournamentId: id, order: "fixture" }),
    safeLoad("tournament table", () => loadPublicTournament(id)),
  ]);
  if (!tournament) notFound();

  return (
    <TournamentManager
      tournament={tournament}
      allTeams={teams.map((t) => ({ id: t.id, name: t.name, shortName: t.shortName, colour: t.colour, icon: t.icon, logoUrl: t.logoUrl }))}
      fixtures={fixtures}
      publicData={pub ? { tables: pub.tables, matches: pub.matches } : null}
    />
  );
}
