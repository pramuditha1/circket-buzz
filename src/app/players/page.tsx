import type { Metadata } from "next";
import { PlayersView } from "@/features/players/players-view";
import { listPublicPlayers } from "@/server/public/loaders";

export const metadata: Metadata = { title: "Players" };

export default async function PlayersPage() {
  return <PlayersView players={await listPublicPlayers()} />;
}
