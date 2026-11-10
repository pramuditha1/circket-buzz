import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TeamEditor } from "@/features/teams/team-editor";
import { listPlayers, playerTeamIndex } from "@/server/services/players";
import { getTeam } from "@/server/services/teams";

export async function generateMetadata({ params }: PageProps<"/teams/[id]">): Promise<Metadata> {
  const { id } = await params;
  const team = await getTeam(id).catch(() => null);
  return { title: team?.name ?? "Team" };
}

export default async function TeamPage({ params }: PageProps<"/teams/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const team = await getTeam(id);
  if (!team) notFound();
  const [players, teamIndex] = await Promise.all([listPlayers({ includeArchived: true }), playerTeamIndex()]);
  // A player can only be in one team: anyone on a different team isn't offered here.
  const takenIds = Object.entries(teamIndex)
    .filter(([, teams]) => teams.some((t) => t !== team.id))
    .map(([playerId]) => playerId);
  // Squad players may be archived; keep them visible in the squad.
  return <TeamEditor team={team} players={players.filter((p) => !p.archived || team.playerIds.includes(p.id))} takenIds={takenIds} />;
}
