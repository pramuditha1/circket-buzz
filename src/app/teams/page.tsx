import type { Metadata } from "next";
import { Suspense } from "react";
import { TeamsView } from "@/features/teams/teams-view";

export const metadata: Metadata = { title: "Teams" };

export default function TeamsPage() {
  // TeamsView reads `?new=1`, so it renders on the client inside Suspense.
  return (
    <Suspense>
      <TeamsView />
    </Suspense>
  );
}
