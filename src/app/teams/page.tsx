import type { Metadata } from "next";
import { Suspense } from "react";
import { TeamsView } from "@/features/teams/teams-view";
import { getPlayersByIds } from "@/server/services/players";
import { listTeams } from "@/server/services/teams";

export const metadata: Metadata = { title: "Teams" };

export default async function TeamsPage() {
  const teams = await listTeams();
  const captains = await getPlayersByIds(teams.map((t) => t.captainId).filter(Boolean) as string[]);
  return (
    <Suspense>
      <TeamsView teams={teams} captainNames={Object.fromEntries(captains.map((p) => [p.id, p.name]))} />
    </Suspense>
  );
}
