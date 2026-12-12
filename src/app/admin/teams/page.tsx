import type { Metadata } from "next";
import { AdminHeader } from "@/features/admin/ui/layout";
import { AdminTeamsList } from "@/features/teams/admin-teams-list";
import { requireAdminPage } from "@/server/auth";
import { listTeams } from "@/server/services/teams";

export const metadata: Metadata = { title: "Teams" };

export default async function AdminTeamsPage() {
  await requireAdminPage("/admin/teams");
  const teams = await listTeams();
  return (
    <>
      <AdminHeader back={{ href: "/admin", label: "Admin" }} title="Teams" subtitle="Tap a team to add or change its players." />
      <AdminTeamsList teams={teams} />
    </>
  );
}
