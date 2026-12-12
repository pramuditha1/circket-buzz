import type { Metadata } from "next";
import { StatsView } from "@/features/stats/stats-view";
import { loadPublicStats } from "@/server/public/loaders";

export const metadata: Metadata = { title: "Stats" };

export default async function StatsPage() {
  return <StatsView initial={await loadPublicStats({})} />;
}
