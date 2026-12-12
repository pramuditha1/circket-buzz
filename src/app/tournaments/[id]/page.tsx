import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TournamentView } from "@/features/tournaments/tournament-view";
import { loadPublicStats, loadPublicTournament } from "@/server/public/loaders";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const t = await loadPublicTournament(id).catch(() => null);
  return { title: t?.name ?? "League" };
}

export default async function TournamentPage({ params }: Props) {
  const { id } = await params;
  const [t, stats] = await Promise.all([loadPublicTournament(id), loadPublicStats({ tournamentId: id })]);
  if (!t) notFound();
  return <TournamentView initial={t} initialStats={stats} />;
}
