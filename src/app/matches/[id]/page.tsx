import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MatchPage } from "@/features/matches/match-page";
import { getMatchView } from "@/server/services/matches";

export const metadata: Metadata = { title: "Match" };

export default async function MatchRoute({ params }: PageProps<"/matches/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const view = await getMatchView(id);
  if (!view) notFound();
  return <MatchPage view={view} />;
}
