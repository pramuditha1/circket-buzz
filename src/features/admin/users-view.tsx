"use client";

import { Crown, KeyRound, Link2, MailX, ShieldCheck, Trash2, UserPlus, UserRound } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState, FieldLabel, Input, Pill } from "@/components/ui/misc";
import { Confirm, Modal } from "@/components/ui/modal";
import type { AdminUserView, InviteView } from "@/contracts/models";
import { createInviteAction, createUserAction, removeUserAction, resetPasswordAction, revokeInviteAction } from "@/server/actions/users";
import { formatDay, timeAgo } from "./ui/format";
import { List, SectionTitle, StickyAction } from "./ui/layout";
import { ShareBox } from "./ui/share-box";
import { checkNewPassword, checkUsername, makeTempPassword } from "./ui/validate";
import { useAdminAction } from "./ui/use-action";

function loginMessage(origin: string, username: string, password: string) {
  return `SR Cricket admin login\n${origin}/login\nUsername: ${username}\nTemporary password: ${password}\nYou will choose your own password after signing in.`;
}

export function UsersView({ users, invites, me }: { users: AdminUserView[]; invites: InviteView[]; me: { userId: string; isSuper: boolean } }) {
  const { run, pending } = useAdminAction();
  const [invite, setInvite] = useState<{ url: string; expiresAt: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [resetFor, setResetFor] = useState<AdminUserView | null>(null);
  const [removeFor, setRemoveFor] = useState<AdminUserView | null>(null);
  const [revokeFor, setRevokeFor] = useState<InviteView | null>(null);
  const [sendLogin, setSendLogin] = useState<{ username: string; password: string; isNew: boolean } | null>(null);

  const active = users.filter((u) => !u.disabled);
  const removed = users.filter((u) => u.disabled);

  function makeInvite() {
    run(() => createInviteAction(), { onOk: (d) => setInvite(d) });
  }

  return (
    <>
      <p className="mb-4 text-[15px] text-muted-foreground">Admins can score matches and change teams and tournaments.</p>

      <List>
        {active.map((u) => {
          const isMe = u.id === me.userId;
          const canManage = me.isSuper && !u.isSuper && !isMe;
          return (
            <li key={u.id} className="rounded-2xl border border-border bg-surface p-3 shadow-card">
              <div className="flex min-h-12 items-center gap-3">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary-soft-foreground">
                  {u.isSuper ? <Crown className="size-5" /> : <UserRound className="size-5" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-1.5 text-[17px] font-semibold">
                    <span className="truncate">{u.username}</span>
                    {u.isSuper && <Pill className="bg-warning-soft text-warning-soft-foreground">Main admin</Pill>}
                    {isMe && <Pill>You</Pill>}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {u.mustChangePassword
                      ? "Has not chosen a password yet"
                      : u.lastLoginAt
                        ? `Last signed in ${timeAgo(u.lastLoginAt)}`
                        : "Never signed in"}
                  </p>
                </div>
              </div>
              {canManage && (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <Button variant="outline" className="h-12" onClick={() => setResetFor(u)} disabled={pending}>
                    <KeyRound className="size-4" />
                    New password
                  </Button>
                  <Button variant="danger-soft" className="h-12" onClick={() => setRemoveFor(u)} disabled={pending}>
                    <Trash2 className="size-4" />
                    Remove
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </List>

      <SectionTitle>Invite links waiting</SectionTitle>
      {invites.length === 0 ? (
        <EmptyState
          className="py-8"
          icon={<Link2 />}
          title="No invite links waiting"
          description="Tap “Invite an admin” to make a link you can send on WhatsApp."
        />
      ) : (
        <List>
          {invites.map((i) => (
            <li key={i.id} className="flex min-h-16 items-center gap-3 rounded-2xl border border-border bg-surface p-3 shadow-card">
              <Link2 className="size-5 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <p className="font-medium">Made by {i.createdByName}</p>
                <p className="text-sm text-muted-foreground">Works until {formatDay(i.expiresAt)}</p>
              </div>
              <Button variant="ghost" onClick={() => setRevokeFor(i)} disabled={pending} className="h-12">
                <MailX className="size-4" />
                Cancel
              </Button>
            </li>
          ))}
        </List>
      )}

      {removed.length > 0 && (
        <>
          <SectionTitle>Removed</SectionTitle>
          <p className="text-[15px] text-muted-foreground">{removed.map((u) => u.username).join(", ")}</p>
        </>
      )}

      <div className="mt-6 flex justify-center">
        <Button variant="outline" size="lg" onClick={() => setAdding(true)} className="w-full">
          <UserPlus className="size-5" />
          Add admin directly
        </Button>
      </div>

      <StickyAction>
        <Button size="lg" onClick={makeInvite} disabled={pending}>
          <Link2 className="size-5" />
          Invite an admin
        </Button>
      </StickyAction>

      {/* Invite link: shown once */}
      <Modal
        open={!!invite}
        onOpenChange={(o) => !o && setInvite(null)}
        title="Send this invite link"
        description={invite ? `It works once, until ${formatDay(invite.expiresAt)}. Copy it now: it is shown only once.` : undefined}
      >
        {invite && (
          <ShareBox
            title="SR Cricket invite"
            display={invite.url}
            copyValue={invite.url}
            message={`You're invited to help score SR Cricket matches. Open this link to make your login (works once, for 7 days):\n${invite.url}`}
          />
        )}
      </Modal>

      <AddAdminModal
        open={adding}
        onOpenChange={setAdding}
        onCreated={(username, password) => {
          setAdding(false);
          setSendLogin({ username, password, isNew: true });
        }}
      />

      {resetFor && (
        <ResetPasswordModal
          key={resetFor.id}
          user={resetFor}
          onOpenChange={(o) => !o && setResetFor(null)}
          onDone={(password) => {
            const username = resetFor.username;
            setResetFor(null);
            setSendLogin({ username, password, isNew: false });
          }}
        />
      )}

      <Modal
        open={!!sendLogin}
        onOpenChange={(o) => !o && setSendLogin(null)}
        title={sendLogin?.isNew ? `${sendLogin.username} can sign in now` : "New password saved"}
        description="Send these details. They choose their own password after signing in."
      >
        {sendLogin && (
          <ShareBox
            title="SR Cricket login"
            display={`Username: ${sendLogin.username}\nPassword: ${sendLogin.password}`}
            message={loginMessage(typeof window === "undefined" ? "" : window.location.origin, sendLogin.username, sendLogin.password)}
          />
        )}
      </Modal>

      <Confirm
        open={!!removeFor}
        onOpenChange={(o) => !o && setRemoveFor(null)}
        title={`Remove ${removeFor?.username ?? ""}?`}
        description="They are signed out on every phone and can't sign in again. Scores they entered stay."
        confirmLabel="Remove admin"
        icon={<Trash2 className="size-6" />}
        onConfirm={() => {
          const u = removeFor;
          if (u) run(() => removeUserAction(u.id), { success: `${u.username} removed` });
        }}
      />
      <Confirm
        open={!!revokeFor}
        onOpenChange={(o) => !o && setRevokeFor(null)}
        title="Cancel this invite link?"
        description="Nobody can use the link after this. You can make a new one any time."
        confirmLabel="Cancel link"
        icon={<MailX className="size-6" />}
        onConfirm={() => {
          const i = revokeFor;
          if (i) run(() => revokeInviteAction(i.id), { success: "Invite link cancelled" });
        }}
      />
    </>
  );
}

function AddAdminModal({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onCreated: (username: string, password: string) => void;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState(() => makeTempPassword());
  const [error, setError] = useState<string | null>(null);
  const { run, pending } = useAdminAction();

  function submit(e?: React.FormEvent) {
    e?.preventDefault();
    const problem = checkUsername(username) ?? checkNewPassword(password);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    const u = username.trim();
    run(() => createUserAction({ username: u, tempPassword: password }), {
      onFail: (r) => {
        setError(r.error);
        return r.code !== "auth";
      },
      onOk: () => {
        onCreated(u, password);
        setUsername("");
        setPassword(makeTempPassword());
      },
    });
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Add an admin"
      description="Make a login for a scorer. They choose their own password when they first sign in."
      footer={
        <Button size="lg" className="w-full" onClick={() => submit()} disabled={pending}>
          <UserPlus className="size-5" />
          Add admin
        </Button>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-5 pt-1" noValidate>
        <div>
          <FieldLabel htmlFor="new-username">Username</FieldLabel>
          <Input
            id="new-username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="off"
            placeholder="e.g. nimal"
            autoFocus
          />
        </div>
        <div>
          <FieldLabel htmlFor="temp-password">Temporary password</FieldLabel>
          <div className="flex gap-2">
            <Input
              id="temp-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="off"
              className="font-mono"
            />
            <Button variant="outline" className="h-12" onClick={() => setPassword(makeTempPassword())}>
              New
            </Button>
          </div>
        </div>
        {error && (
          <p role="alert" className="rounded-2xl bg-accent-soft p-3 text-[15px] font-medium text-accent-soft-foreground">
            {error}
          </p>
        )}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function ResetPasswordModal({ user, onOpenChange, onDone }: { user: AdminUserView; onOpenChange: (o: boolean) => void; onDone: (password: string) => void }) {
  const [password, setPassword] = useState(() => makeTempPassword());
  const [error, setError] = useState<string | null>(null);
  const { run, pending } = useAdminAction();

  function submit(e?: React.FormEvent) {
    e?.preventDefault();
    const problem = checkNewPassword(password);
    if (problem) {
      setError(problem);
      return;
    }
    run(() => resetPasswordAction(user.id, password), {
      onFail: (r) => {
        setError(r.error);
        return r.code !== "auth";
      },
      onOk: () => onDone(password),
    });
  }

  return (
    <Modal
      open
      onOpenChange={onOpenChange}
      title={`New password for ${user.username}`}
      description="Their old password stops working and they are signed out. They choose their own password after signing in."
      footer={
        <Button size="lg" className="w-full" onClick={() => submit()} disabled={pending}>
          <ShieldCheck className="size-5" />
          Set new password
        </Button>
      }
    >
      <form onSubmit={submit} className="pt-1" noValidate>
        <FieldLabel htmlFor="reset-password">Temporary password</FieldLabel>
        <div className="flex gap-2">
          <Input
            id="reset-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="off"
            className="font-mono"
          />
          <Button variant="outline" className="h-12" onClick={() => setPassword(makeTempPassword())}>
            New
          </Button>
        </div>
        {error && (
          <p role="alert" className="mt-3 rounded-2xl bg-accent-soft p-3 text-[15px] font-medium text-accent-soft-foreground">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}
