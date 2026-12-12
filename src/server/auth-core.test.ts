import { describe, expect, it } from "vitest";
import { hashPassword, signSession, validateNewPassword, validateUsername, verifyPassword, verifySession } from "./auth-core";

describe("auth core", () => {
  it("hashes and verifies passwords", async () => {
    const h = await hashPassword("correct horse");
    expect(h).not.toContain("correct horse");
    expect(await verifyPassword("correct horse", h)).toBe(true);
    expect(await verifyPassword("wrong horse", h)).toBe(false);
    expect(await verifyPassword("x", "not-a-hash")).toBe(false);
  });

  it("validates passwords and usernames", () => {
    expect(validateNewPassword("short")).toMatch(/8/);
    expect(validateNewPassword("long enough")).toBeNull();
    expect(validateNewPassword("x".repeat(73))).toMatch(/72/);
    expect(validateUsername("ab")).not.toBeNull();
    expect(validateUsername("kasun.p")).toBeNull();
    expect(validateUsername("bad name")).not.toBeNull();
  });

  it("signs and verifies a session JWT; rejects tampering", async () => {
    const token = await signSession({ userId: "u1", username: "kasun", isSuper: false, sv: 3 });
    expect(await verifySession(token)).toEqual({ userId: "u1", username: "kasun", isSuper: false, sv: 3 });
    const [h, p, s] = token.split(".");
    const forged = JSON.parse(Buffer.from(p, "base64url").toString());
    forged.sup = true;
    const tampered = [h, Buffer.from(JSON.stringify(forged)).toString("base64url"), s].join(".");
    expect(await verifySession(tampered)).toBeNull();
    expect(await verifySession("garbage")).toBeNull();
    expect(await verifySession(undefined)).toBeNull();
  });
});
