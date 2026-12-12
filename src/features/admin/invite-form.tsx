"use client";

import { CircleAlert, UserPlus } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { FieldLabel, Input } from "@/components/ui/misc";
import { acceptInviteAction } from "@/server/actions/auth";
import { checkNewPassword, checkUsername } from "./ui/validate";
import { PasswordInput } from "./ui/password-input";

export function InviteForm({ token }: { token: string }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const problem =
      checkUsername(username) ?? checkNewPassword(password) ?? (password !== confirm ? "The two passwords are not the same." : null);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        const r = await acceptInviteAction({ token, username: username.trim(), password });
        if (r && !r.ok) setError(r.error);
      } catch {
        setError("Couldn't reach the server. Check your signal and try again.");
      }
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
      <div>
        <FieldLabel htmlFor="username">Choose a username</FieldLabel>
        <Input
          id="username"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="e.g. kasun"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoFocus
        />
        <p className="mt-1.5 text-sm text-muted-foreground">Letters and numbers, at least 3. You type this to sign in.</p>
      </div>
      <div>
        <FieldLabel htmlFor="password">Choose a password</FieldLabel>
        <PasswordInput id="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <p className="mt-1.5 text-sm text-muted-foreground">At least 8 characters.</p>
      </div>
      <div>
        <FieldLabel htmlFor="confirm">Type the password again</FieldLabel>
        <PasswordInput id="confirm" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      </div>
      {error && (
        <div role="alert" className="flex gap-2.5 rounded-2xl bg-accent-soft p-3.5 text-[15px] font-medium text-accent-soft-foreground">
          <CircleAlert className="mt-0.5 size-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      <Button type="submit" size="lg" className="w-full text-lg" disabled={pending}>
        <UserPlus className="size-5" />
        {pending ? "Creating…" : "Create my account"}
      </Button>
    </form>
  );
}
