"use client";

import { CircleAlert, KeyRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldLabel } from "@/components/ui/misc";
import { changePasswordAction } from "@/server/actions/auth";
import { checkNewPassword } from "./ui/validate";
import { PasswordInput } from "./ui/password-input";
import { useAdminAction } from "./ui/use-action";

export function ChangePasswordForm({ first }: { first: boolean }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { run, pending } = useAdminAction();
  const router = useRouter();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const problem =
      (!current ? "Type your current password." : null) ??
      checkNewPassword(next) ??
      (next !== confirm ? "The two new passwords are not the same." : null) ??
      (next === current ? "Choose a password that is different from the current one." : null);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    run(() => changePasswordAction({ current, next }), {
      success: "Password changed. Other phones were signed out.",
      onFail: (r) => {
        setError(r.error);
        return r.code !== "auth";
      },
      onOk: () => {
        setCurrent("");
        setNext("");
        setConfirm("");
        if (first) router.push("/admin");
      },
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
      <div>
        <FieldLabel htmlFor="current">{first ? "Temporary password" : "Current password"}</FieldLabel>
        <PasswordInput id="current" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
      </div>
      <div>
        <FieldLabel htmlFor="next">New password</FieldLabel>
        <PasswordInput id="next" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
        <p className="mt-1.5 text-sm text-muted-foreground">At least 8 characters.</p>
      </div>
      <div>
        <FieldLabel htmlFor="confirm">Type the new password again</FieldLabel>
        <PasswordInput id="confirm" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      </div>
      {error && (
        <div role="alert" className="flex gap-2.5 rounded-2xl bg-accent-soft p-3.5 text-[15px] font-medium text-accent-soft-foreground">
          <CircleAlert className="mt-0.5 size-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        <KeyRound className="size-5" />
        {pending ? "Saving…" : "Save password"}
      </Button>
    </form>
  );
}
