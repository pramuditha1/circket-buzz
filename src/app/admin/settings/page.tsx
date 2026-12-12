import type { Metadata } from "next";
import { safeLoad } from "@/features/admin/server/safe";
import { AdminHeader } from "@/features/admin/ui/layout";
import { SettingsView } from "@/features/settings/settings-view";
import { requireAdminPage } from "@/server/auth";
import { getLiveSpeed, pingDb } from "@/server/services/settings";

export const metadata: Metadata = { title: "Settings" };

export default async function AdminSettingsPage() {
  await requireAdminPage("/admin/settings");
  const [speed, db] = await Promise.all([safeLoad("live speed", getLiveSpeed), safeLoad("db ping", pingDb)]);
  return (
    <>
      <AdminHeader back={{ href: "/admin", label: "Admin" }} title="Settings" />
      <SettingsView speed={speed ?? "normal"} db={db} />
    </>
  );
}
