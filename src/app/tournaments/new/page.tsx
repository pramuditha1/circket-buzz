import type { Metadata } from "next";
import { NewTournamentWizard } from "@/features/tournaments/new-tournament-wizard";
import { listTeams } from "@/server/services/teams";

export const metadata: Metadata = { title: "New tournament" };

export default async function NewTournamentPage() {
  return <NewTournamentWizard teams={await listTeams()} />;
}
