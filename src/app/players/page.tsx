import type { Metadata } from "next";
import { PlayersView } from "@/features/players/players-view";

export const metadata: Metadata = { title: "Players" };

export default function PlayersPage() {
  return <PlayersView />;
}
