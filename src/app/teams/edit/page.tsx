import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/misc";
import { TeamEditor } from "@/features/teams/team-editor";

export const metadata: Metadata = { title: "Team" };

/** `/teams/edit?id=…`: a query param rather than `[id]`, because the app is a static export. */
export default function TeamEditPage() {
  return (
    <Suspense fallback={<Skeleton className="h-40" />}>
      <TeamEditor />
    </Suspense>
  );
}
