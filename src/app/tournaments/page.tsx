import { Trophy } from "lucide-react";
import type { Metadata } from "next";
import { ComingSoon } from "@/features/coming-soon";

export const metadata: Metadata = { title: "Tournaments" };

export default function TournamentsPage() {
  return (
    <ComingSoon icon={<Trophy />} title="Tournaments" subtitle="Leagues, knockouts and group stages" heading="Coming in the next phase">
      Tournament wizard with format tiles, the animated draw, and fixtures. Get your teams and squads ready first.
    </ComingSoon>
  );
}
