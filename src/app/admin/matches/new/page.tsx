import type { Metadata } from "next";
import { FriendlyForm } from "@/features/admin/friendly-form";
import { AdminHeader } from "@/features/admin/ui/layout";
import { requireAdminPage } from "@/server/auth";
import { listTeams } from "@/server/services/teams";

export const metadata: Metadata = { title: "Friendly match" };

export default async function NewFriendlyPage() {
  await requireAdminPage("/admin/matches/new");
  const teams = await listTeams();
  return (
    <>
      <AdminHeader back={{ href: "/admin", label: "Admin" }} title="Friendly match" subtitle="Not part of a tournament. Pick two teams." />
      <FriendlyForm teams={teams.map((t) => ({ id: t.id, name: t.name, shortName: t.shortName, colour: t.colour, icon: t.icon, logoUrl: t.logoUrl }))} />
    </>
  );
}
