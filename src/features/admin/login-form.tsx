"use client";

import { CircleAlert, LogIn } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { FieldLabel, Input } from "@/components/ui/misc";
import { loginAction } from "@/server/actions/auth";
import { PasswordInput } from "./ui/password-input";

export function LoginForm({ next }: { next: string | null }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError("Type your username and password.");
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        const r = await loginAction({ username: username.trim(), password, next });
        // On success the action redirects, so a result here is always a failure.
        if (r && !r.ok) setError(r.error);
      } catch {
        setError("Couldn't reach the server. Check your signal and try again.");
      }
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
      <div>
        <FieldLabel htmlFor="username">Username</FieldLabel>
        <Input
          id="username"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoFocus
        />
      </div>
      <div>
        <FieldLabel htmlFor="password">Password</FieldLabel>
        <PasswordInput
          id="password"
          name="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      {error && (
        <div role="alert" className="flex gap-2.5 rounded-2xl bg-accent-soft p-3.5 text-[15px] font-medium text-accent-soft-foreground">
          <CircleAlert className="mt-0.5 size-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      <Button type="submit" size="lg" className="w-full text-lg" disabled={pending}>
        <LogIn className="size-5" />
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
