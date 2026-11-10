import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PlayerProfile } from "@/features/players/player-profile";
import { getPlayerProfile } from "@/server/services/stats";

export const metadata: Metadata = { title: "Player" };

export default async function PlayerPage({ params }: PageProps<"/players/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const profile = await getPlayerProfile(id);
  if (!profile) notFound();
  return <PlayerProfile {...profile} />;
}
