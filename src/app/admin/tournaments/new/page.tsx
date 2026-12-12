import type { Metadata } from "next";
import { AdminHeader } from "@/features/admin/ui/layout";
import { NewTournamentWizard } from "@/features/tournaments/new-tournament-wizard";
import { requireAdminPage } from "@/server/auth";
import { listTeams } from "@/server/services/teams";

export const metadata: Metadata = { title: "New tournament" };

export default async function NewTournamentPage() {
  await requireAdminPage("/admin/tournaments/new");
  const teams = await listTeams();
  return (
    <>
      <AdminHeader back={{ href: "/admin/tournaments", label: "Tournaments" }} title="New tournament" />
      <NewTournamentWizard teams={teams.map((t) => ({ id: t.id, name: t.name, shortName: t.shortName, colour: t.colour, icon: t.icon, logoUrl: t.logoUrl }))} />
    </>
  );
}
