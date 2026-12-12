import { ArrowLeft, LinkIcon, UserPlus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui/misc";
import { InviteForm } from "@/features/admin/invite-form";
import { formatDay } from "@/features/admin/ui/format";
import { checkInvite } from "@/server/services/invites";

export const metadata: Metadata = { title: "Join as admin", referrer: "no-referrer" };

const REASONS = {
  invalid: "This invite link is not valid.",
  used: "This invite link was already used.",
  expired: "This invite link has expired.",
  revoked: "This invite link was cancelled.",
} as const;

export default async function InvitePage({ params }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  const check = await checkInvite(token);

  return (
    <div className="mx-auto flex w-full max-w-sm flex-col pt-2 sm:pt-10">
      {check.ok ? (
        <>
          <div className="mb-6 flex flex-col items-center text-center">
            <span className="mb-3 grid size-16 place-items-center rounded-3xl bg-primary text-primary-foreground shadow-sm">
              <UserPlus className="size-8" />
            </span>
            <h1 className="text-2xl font-bold tracking-tight">Join SR Cricket</h1>
            <p className="mt-1 text-[15px] text-muted-foreground">
              <strong className="text-foreground">{check.invitedBy}</strong> invited you to help score matches. This link works until{" "}
              {formatDay(check.expiresAt.toISOString())}.
            </p>
          </div>
          <Card className="p-5">
            <InviteForm token={token} />
          </Card>
        </>
      ) : (
        <Card className="flex flex-col items-center p-6 text-center">
          <span className="mb-3 grid size-16 place-items-center rounded-3xl bg-warning-soft text-warning-soft-foreground">
            <LinkIcon className="size-8" />
          </span>
          <h1 className="text-xl font-bold">{REASONS[check.reason]}</h1>
          <p className="mt-2 text-[15px] text-muted-foreground">Ask an admin to send you a new invite link.</p>
          <Link href="/login" className="mt-5 inline-flex h-12 items-center rounded-xl px-4 font-medium text-primary hover:underline">
            I already have a login
          </Link>
        </Card>
      )}
      <Link
        href="/"
        className="mx-auto mt-4 inline-flex h-12 items-center gap-2 rounded-xl px-3 text-[15px] font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        Back to live scores
      </Link>
    </div>
  );
}
