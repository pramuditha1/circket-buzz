import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PlayerProfile } from "@/features/players/player-profile";
import { loadPublicPlayer } from "@/server/public/loaders";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const p = await loadPublicPlayer(id).catch(() => null);
  return { title: p?.player.name ?? "Player" };
}

export default async function PlayerRoute({ params }: Props) {
  const { id } = await params;
  const data = await loadPublicPlayer(id);
  if (!data) notFound();
  return <PlayerProfile data={data} />;
}
