import "@xyflow/react/dist/style.css";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TournamentView } from "@/features/tournaments/tournament-view";
import { loadTournamentView } from "@/server/services/tournament-view";

export const metadata: Metadata = { title: "Tournament" };

export default async function TournamentPage({ params }: PageProps<"/tournaments/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const data = await loadTournamentView(id);
  if (!data) notFound();
  return <TournamentView t={data} />;
}
