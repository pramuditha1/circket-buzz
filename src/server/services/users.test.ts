import { describe, expect, it } from "vitest";
import { setupTestDb } from "@/test/db";
import { cols } from "@/db/collections";
import { adminFromSession, verifyPassword, type AdminUser } from "@/server/auth-core";
import { MAX_PER_USER_IP, checkLoginAllowed, clearLoginFailures, recordLoginFailure } from "@/server/rate-limit";
import { changePassword, createUser, ensureSuperAdmin, findUserByUsername, listUsers, removeUser, resetPassword } from "./users";
import { acceptInvite, checkInvite, createInvite, listInvites, revokeInvite } from "./invites";

setupTestDb();

async function superAdmin(): Promise<AdminUser> {
  await ensureSuperAdmin({ username: "admin", password: "first-password" });
  const u = (await findUserByUsername("admin"))!;
  return { userId: u._id, username: u.username, isSuper: true, sv: u.sessionVersion, mustChangePassword: false };
}

describe("users", () => {
  it("ensureSuperAdmin creates once and never overwrites the password", async () => {
    expect(await ensureSuperAdmin({ username: "admin", password: "first-password" })).toBe("created");
    expect(await ensureSuperAdmin({ username: "admin", password: "second-password" })).toBe("exists");
    const u = (await findUserByUsername("ADMIN"))!;
    expect(await verifyPassword("first-password", u.passwordHash)).toBe(true);
    expect(await ensureSuperAdmin({ username: "admin", password: "second-password" }, { resetPassword: true })).toBe("reset");
    const after = (await findUserByUsername("admin"))!;
    expect(await verifyPassword("second-password", after.passwordHash)).toBe(true);
    expect(after.sessionVersion).toBe(u.sessionVersion + 1);
    expect(await ensureSuperAdmin({ username: "x", password: "" })).toBe("exists");
  });

  it("skips without a password and never creates a second super user", async () => {
    expect(await ensureSuperAdmin({ username: "admin", password: "" })).toBe("skipped");
    await ensureSuperAdmin({ username: "admin", password: "first-password" });
    await ensureSuperAdmin({ username: "boss", password: "first-password" });
    const { users } = await cols();
    expect(await users.countDocuments({ isSuper: true })).toBe(1);
  });

  it("change password bumps sessionVersion and locks out old sessions", async () => {
    const by = await superAdmin();
    const v = await createUser({ username: "kasun", password: "temp-pass-1", mustChangePassword: true }, by);
    expect(v.mustChangePassword).toBe(true);
    const before = (await findUserByUsername("kasun"))!;
    const oldSession = { userId: before._id, username: "kasun", isSuper: false, sv: before.sessionVersion };
    await expect(changePassword(before._id, "wrong-pass", "new-pass-123")).rejects.toThrow(/current password/);
    const { sessionVersion } = await changePassword(before._id, "temp-pass-1", "new-pass-123");
    expect(sessionVersion).toBe(before.sessionVersion + 1);
    const after = (await findUserByUsername("kasun"))!;
    expect(after.mustChangePassword).toBe(false);
    await expect(adminFromSession(oldSession)).rejects.toThrow();
    await expect(adminFromSession({ ...oldSession, sv: sessionVersion })).resolves.toMatchObject({ username: "kasun" });
  });

  it("super admin can reset and remove others, but not itself; others can't", async () => {
    const by = await superAdmin();
    const v = await createUser({ username: "dilan", password: "temp-pass-1", mustChangePassword: true }, by);
    const dilan: AdminUser = { userId: v.id, username: "dilan", isSuper: false, sv: 1, mustChangePassword: false };
    await expect(removeUser(by.userId, by)).rejects.toThrow(/yourself/);
    await expect(removeUser(by.userId, dilan)).rejects.toThrow(/main admin/);
    await expect(resetPassword(by.userId, "another-pass", dilan)).rejects.toThrow(/main admin/);
    await resetPassword(v.id, "reset-pass-1", by);
    expect((await findUserByUsername("dilan"))!.mustChangePassword).toBe(true);
    await removeUser(v.id, by);
    const list = await listUsers();
    expect(list.find((u) => u.username === "dilan")?.disabled).toBe(true);
    expect(list[0].isSuper).toBe(true);
    expect(JSON.stringify(list)).not.toContain("passwordHash");
  });

  it("username taken is refused", async () => {
    const by = await superAdmin();
    await expect(createUser({ username: "Admin", password: "temp-pass-1", mustChangePassword: true }, by)).rejects.toThrow(/taken/);
  });
});

describe("login rate limit", () => {
  it("blocks after 10 failures per username+IP, and clears on success", async () => {
    for (let i = 0; i < MAX_PER_USER_IP; i++) {
      expect(await checkLoginAllowed("kasun", "1.2.3.4")).toBe(true);
      await recordLoginFailure("kasun", "1.2.3.4");
    }
    expect(await checkLoginAllowed("kasun", "1.2.3.4")).toBe(false);
    expect(await checkLoginAllowed("kasun", "5.6.7.8")).toBe(true);
    // An expired window no longer blocks.
    expect(await checkLoginAllowed("kasun", "1.2.3.4", new Date(Date.now() + 11 * 60 * 1000))).toBe(true);
    await clearLoginFailures("kasun", "1.2.3.4");
    expect(await checkLoginAllowed("kasun", "1.2.3.4")).toBe(true);
  });

  it("blocks an IP after 30 failures across usernames", async () => {
    for (let i = 0; i < 30; i++) await recordLoginFailure(`user${i}`, "9.9.9.9");
    expect(await checkLoginAllowed("someone-new", "9.9.9.9")).toBe(false);
  });
});

describe("invites", () => {
  it("is single use", async () => {
    const by = await superAdmin();
    const { token } = await createInvite(by);
    expect(await checkInvite(token)).toMatchObject({ ok: true, invitedBy: "admin" });
    expect((await listInvites()).length).toBe(1);
    const user = await acceptInvite(token, { username: "gayan", password: "gayan-pass-1" });
    expect(user.username).toBe("gayan");
    expect(user.mustChangePassword).toBe(false);
    expect(await checkInvite(token)).toEqual({ ok: false, reason: "used" });
    await expect(acceptInvite(token, { username: "gayan2", password: "gayan-pass-1" })).rejects.toThrow(/already used/);
    expect((await listInvites()).length).toBe(0);
    const { invites } = await cols();
    expect(JSON.stringify(await invites.find().toArray())).not.toContain(token);
  });

  it("expired and revoked invites are refused", async () => {
    const by = await superAdmin();
    const old = await createInvite(by, new Date(Date.now() - 8 * 24 * 3600 * 1000));
    expect(await checkInvite(old.token)).toEqual({ ok: false, reason: "expired" });
    const r = await createInvite(by);
    await revokeInvite(r.id, by);
    expect(await checkInvite(r.token)).toEqual({ ok: false, reason: "revoked" });
    await expect(acceptInvite(r.token, { username: "x-user", password: "x-pass-123" })).rejects.toThrow(/cancelled/);
    expect(await checkInvite("nonsense-token-123")).toEqual({ ok: false, reason: "invalid" });
  });

  it("a taken username un-claims the invite so it can be used again", async () => {
    const by = await superAdmin();
    const { token } = await createInvite(by);
    await expect(acceptInvite(token, { username: "admin", password: "some-pass-1" })).rejects.toThrow(/taken/);
    expect(await checkInvite(token)).toMatchObject({ ok: true });
    await expect(acceptInvite(token, { username: "nuwan", password: "some-pass-1" })).resolves.toMatchObject({ username: "nuwan" });
  });
});
