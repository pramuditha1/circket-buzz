import type { Metadata } from "next";
import { SectionTitle } from "@/features/public/ui/bits";
import { isLiveStatus } from "@/features/public/ui/format";
import { MatchCardView } from "@/features/public/ui/match-card";
import { listPublicMatches } from "@/server/public/loaders";

export const metadata: Metadata = { title: "Matches" };

export default async function MatchesPage() {
  const all = await listPublicMatches();
  const live = all.filter((m) => isLiveStatus(m.status));
  const upcoming = all
    .filter((m) => m.status === "scheduled")
    .sort((a, b) => (a.scheduledAt ?? "~").localeCompare(b.scheduledAt ?? "~") || (a.matchNo ?? 0) - (b.matchNo ?? 0));
  const done = all.filter((m) => m.status === "completed" || m.status === "abandoned");
  const section = (title: string, items: typeof all) =>
    items.length > 0 && (
      <section className="mb-8">
        <SectionTitle>{title}</SectionTitle>
        <div className="space-y-3">
          {items.map((m) => (
            <MatchCardView key={m.id} m={m} showTournament big={isLiveStatus(m.status)} />
          ))}
        </div>
      </section>
    );
  return (
    <div className="mx-auto max-w-xl">
      <h1 className="mb-4 text-2xl font-extrabold tracking-tight">Matches</h1>
      {all.length === 0 && <p className="rounded-3xl border-2 border-dashed border-border p-8 text-center text-muted-foreground">Matches will appear here soon.</p>}
      {section("Live now", live)}
      {section("Next matches", upcoming)}
      {section("Results", done)}
    </div>
  );
}
