import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { StumpsIcon } from "@/components/cricket-icons";
import { Card } from "@/components/ui/misc";
import { LoginForm } from "@/features/admin/login-form";
import { getAdmin, safeNext } from "@/server/auth";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const raw = Array.isArray(sp.next) ? sp.next[0] : sp.next;
  const next = raw ? safeNext(raw) : null;
  if (await getAdmin()) redirect(next ?? "/admin");

  return (
    <div className="mx-auto flex w-full max-w-sm flex-col pt-2 sm:pt-10">
      <div className="mb-6 flex flex-col items-center text-center">
        <span className="mb-3 grid size-16 place-items-center rounded-3xl bg-primary text-primary-foreground shadow-sm">
          <StumpsIcon size={32} strokeWidth={2.4} />
        </span>
        <h1 className="text-2xl font-bold tracking-tight">Admin sign in</h1>
        <p className="mt-1 text-[15px] text-muted-foreground">For scorers and organisers. Watching? No sign in needed.</p>
      </div>
      <Card className="p-5">
        <LoginForm next={next} />
      </Card>
      <p className="mt-4 text-center text-sm text-muted-foreground">Forgot your password? Ask the main admin to set a new one.</p>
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
