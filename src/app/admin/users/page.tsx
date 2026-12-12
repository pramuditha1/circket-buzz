import type { Metadata } from "next";
import { AdminHeader } from "@/features/admin/ui/layout";
import { UsersView } from "@/features/admin/users-view";
import { requireAdminPage } from "@/server/auth";
import { listInvites } from "@/server/services/invites";
import { listUsers } from "@/server/services/users";

export const metadata: Metadata = { title: "Admins" };

export default async function AdminUsersPage() {
  const admin = await requireAdminPage("/admin/users");
  const [users, invites] = await Promise.all([listUsers(), listInvites()]);
  return (
    <>
      <AdminHeader back={{ href: "/admin", label: "Admin" }} title="Admins" />
      <UsersView users={users} invites={invites} me={{ userId: admin.userId, isSuper: admin.isSuper }} />
    </>
  );
}
