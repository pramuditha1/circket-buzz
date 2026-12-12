import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MatchPage } from "@/features/matches/match-page";
import { matchTitle } from "@/features/public/ui/format";
import { getSession } from "@/server/auth";
import { loadPublicMatch } from "@/server/public/loaders";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const m = await loadPublicMatch(id).catch(() => null);
  return { title: m ? matchTitle(m) : "Match" };
}

export default async function MatchRoute({ params }: Props) {
  const { id } = await params;
  const [initial, session] = await Promise.all([loadPublicMatch(id), getSession()]);
  if (!initial) notFound();
  return <MatchPage initial={initial} isAdmin={!!session} />;
}
