import { KeyRound, LogOut } from "lucide-react";
import type { Metadata } from "next";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/misc";
import { ChangePasswordForm } from "@/features/admin/change-password-form";
import { AdminHeader, Notice } from "@/features/admin/ui/layout";
import { logoutAction } from "@/server/actions/auth";
import { requireAdminPage } from "@/server/auth";

export const metadata: Metadata = { title: "My account" };

export default async function AccountPage({ searchParams }: PageProps<"/admin/account">) {
  const admin = await requireAdminPage("/admin/account");
  const sp = await searchParams;
  const first = sp.first === "1" || admin.mustChangePassword;

  return (
    <>
      <AdminHeader
        back={first ? undefined : { href: "/admin", label: "Admin" }}
        title={first ? "Choose your password" : "My account"}
        subtitle={
          <>
            Signed in as <strong className="text-foreground">{admin.username}</strong>
            {admin.isSuper ? " (main admin)" : ""}
          </>
        }
      />
      {first && (
        <Notice tone="info" icon={<KeyRound />} className="mb-4">
          You signed in with a temporary password. Choose your own password to continue.
        </Notice>
      )}
      <Card className="p-5">
        <h2 className="mb-4 text-lg font-semibold">{first ? "New password" : "Change password"}</h2>
        <ChangePasswordForm first={first} />
      </Card>
      <form action={logoutAction} className="mt-6">
        <Button type="submit" variant="outline" size="lg" className="w-full">
          <LogOut className="size-5" />
          Log out
        </Button>
      </form>
    </>
  );
}
