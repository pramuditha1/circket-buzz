import type { Metadata } from "next";
import { PlayersView } from "@/features/players/players-view";
import { listPlayers, playerTeamIndex } from "@/server/services/players";
import { listTeams } from "@/server/services/teams";

export const metadata: Metadata = { title: "Players" };

export default async function PlayersPage() {
  const [players, teamIndex, teams] = await Promise.all([listPlayers({ includeArchived: true }), playerTeamIndex(), listTeams()]);
  return (
    <PlayersView
      players={players}
      teamIndex={teamIndex}
      teams={teams.map((t) => ({ id: t.id, name: t.name, colour: t.colour, icon: t.icon }))}
    />
  );
}
