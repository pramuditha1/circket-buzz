import { ChartColumn } from "lucide-react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/misc";
import { Leaderboards } from "@/features/stats/leaderboards";
import { getLeaderboards } from "@/server/services/stats";

export const metadata: Metadata = { title: "Stats" };

export default async function StatsPage() {
  const { boards, players, playerTeam, matchCount } = await getLeaderboards({}, 8);
  return (
    <>
      <PageHeader
        icon={<ChartColumn />}
        title="Stats"
        subtitle={matchCount ? `Across ${matchCount} completed ${matchCount === 1 ? "match" : "matches"}` : "Leaderboards across all your matches"}
      />
      <Leaderboards data={{ boards, players, playerTeam, matchCount }} />
    </>
  );
}
