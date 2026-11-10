import { Plus, Swords } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { MatchCard } from "@/components/match-card";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { listMatches } from "@/server/services/matches";

export const metadata: Metadata = { title: "Matches" };

export default async function MatchesPage() {
  const all = await listMatches({ order: "recent", limit: 60 });
  const live = all.filter((m) => m.status === "live" || m.status === "innings-break");
  // Upcoming: only fixtures where both teams are known are ready to start.
  const upcoming = all.filter((m) => m.status === "scheduled" && m.teamA && m.teamB);
  const done = all.filter((m) => m.status === "completed" || m.status === "abandoned");

  const section = (title: string, items: typeof all) =>
    items.length > 0 && (
      <section className="mb-8">
        <h2 className="mb-3 text-lg font-bold">
          {title} <span className="text-muted-foreground">· {items.length}</span>
        </h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {items.map((m) => (
            <MatchCard key={m.id} m={m} showContext />
          ))}
        </div>
      </section>
    );

  return (
    <>
      <PageHeader
        icon={<Swords />}
        title="Matches"
        subtitle="Live, upcoming and finished"
        actions={
          <Button asChild>
            <Link href="/matches/new">
              <Plus className="size-5" /> Quick match
            </Link>
          </Button>
        }
      />
      {all.length === 0 ? (
        <EmptyState
          icon={<Swords />}
          title="No matches yet"
          description="Start a quick friendly between two teams, or create a tournament and draw its fixtures."
          action={
            <Button size="lg" asChild>
              <Link href="/matches/new">
                <Plus className="size-5" /> Start a quick match
              </Link>
            </Button>
          }
        />
      ) : (
        <>
          {section("Live now", live)}
          {section("Ready to play", upcoming)}
          {section("Results", done)}
        </>
      )}
    </>
  );
}
