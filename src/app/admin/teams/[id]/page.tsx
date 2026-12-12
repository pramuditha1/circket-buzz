import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminHeader } from "@/features/admin/ui/layout";
import { TeamLogo } from "@/features/admin/ui/team-logo";
import { plural } from "@/features/admin/ui/format";
import { AdminTeamEditor, type OtherPlayer } from "@/features/teams/admin-team-editor";
import { requireAdminPage } from "@/server/auth";
import { listPlayers } from "@/server/services/players";
import { getTeamWithPlayers, listTeams } from "@/server/services/teams";

export const metadata: Metadata = { title: "Team" };

export default async function AdminTeamPage({ params }: PageProps<"/admin/teams/[id]">) {
  const { id } = await params;
  await requireAdminPage(`/admin/teams/${id}`);
  const [found, allPlayers, teams] = await Promise.all([getTeamWithPlayers(id), listPlayers(), listTeams()]);
  if (!found) notFound();
  const { team, players } = found;
  const teamNames = new Map(teams.map((t) => [t.id, t.name]));
  const others: OtherPlayer[] = allPlayers
    .filter((p) => p.teamId !== team.id)
    .map((p) => ({ id: p.id, name: p.name, teamId: p.teamId, teamName: p.teamId ? (teamNames.get(p.teamId) ?? null) : null }));
  const ordered = [...players].sort((a, b) => a.position - b.position);

  return (
    <>
      <AdminHeader
        back={{ href: "/admin/teams", label: "Teams" }}
        leading={<TeamLogo team={team} size="lg" />}
        title={team.name}
        subtitle={`${team.shortName} · ${plural(ordered.length, "player")}`}
      />
      <AdminTeamEditor team={team} players={ordered} others={others} />
    </>
  );
}
