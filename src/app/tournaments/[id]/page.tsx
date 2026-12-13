import { Settings2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { buttonClasses } from "@/components/ui/button";
import { TournamentView } from "@/features/tournaments/tournament-view";
import { getSession } from "@/server/auth";
import { loadPublicStats, loadPublicTournament } from "@/server/public/loaders";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const t = await loadPublicTournament(id).catch(() => null);
  return { title: t?.name ?? "League" };
}

export default async function TournamentPage({ params }: Props) {
  const { id } = await params;
  const [t, stats, session] = await Promise.all([loadPublicTournament(id), loadPublicStats({ tournamentId: id }), getSession()]);
  if (!t) notFound();
  return (
    <>
      {session && (
        <div className="mx-auto mb-3 max-w-xl">
          <Link href={`/admin/tournaments/${id}`} className={buttonClasses("outline", "md", "h-12 w-full")}>
            <Settings2 className="size-5" />
            Manage: add or delete matches and teams
          </Link>
        </div>
      )}
      <TournamentView initial={t} initialStats={stats} />
    </>
  );
}
