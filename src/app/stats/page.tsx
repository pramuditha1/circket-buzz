import { ChartColumn } from "lucide-react";
import type { Metadata } from "next";
import { ComingSoon } from "@/features/coming-soon";

export const metadata: Metadata = { title: "Stats" };

export default function StatsPage() {
  return (
    <ComingSoon icon={<ChartColumn />} title="Stats" subtitle="Leaderboards across all your matches" heading="Stats appear once matches are scored">
      Most runs, highest score, most wickets, best bowling and best fielder. All are calculated from ball-by-ball
      scoring.
    </ComingSoon>
  );
}
