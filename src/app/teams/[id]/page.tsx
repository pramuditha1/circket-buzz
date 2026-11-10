import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TeamEditor } from "@/features/teams/team-editor";
import { listPlayers, playerTeamIndex } from "@/server/services/players";
import { getTeam, listTeams } from "@/server/services/teams";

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
  const [players, teamIndex, teams] = await Promise.all([listPlayers({ includeArchived: true }), playerTeamIndex(), listTeams()]);
  // Squad players may be archived; keep them visible in the squad.
  return (
    <TeamEditor
      team={team}
      players={players.filter((p) => !p.archived || team.playerIds.includes(p.id))}
      teamIndex={Object.fromEntries(Object.entries(teamIndex).map(([pid, ts]) => [pid, ts.filter((t) => t !== team.id)]))}
      teams={teams.map((t) => ({ id: t.id, name: t.name, colour: t.colour, icon: t.icon }))}
    />
  );
}
