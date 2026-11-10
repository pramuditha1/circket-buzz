import type { Metadata } from "next";
import { NewMatchForm } from "@/features/matches/new-match-form";
import { listTeams } from "@/server/services/teams";

export const metadata: Metadata = { title: "Quick match" };

export default async function NewMatchPage() {
  return <NewMatchForm teams={await listTeams()} />;
}
