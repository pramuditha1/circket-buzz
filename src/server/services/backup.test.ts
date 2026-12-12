import { describe, expect, it } from "vitest";
import { setupTestDb } from "@/test/db";
import { ADMIN, QUICK_RULES, teamWithPlayers } from "@/test/factory";
import { exportAll } from "./backup";
import { createFriendly } from "./fixtures";
import { ensureSuperAdmin } from "./users";
import { createInvite } from "./invites";

setupTestDb();

describe("backup export", () => {
  it("contains teams, players, tournaments and matches, and no users or invites", async () => {
    await ensureSuperAdmin({ username: "admin", password: "first-password" });
    await createInvite(ADMIN);
    const a = await teamWithPlayers("Stars", 2);
    const b = await teamWithPlayers("Kings", 2);
    await createFriendly({ teamAId: a.id, teamBId: b.id, rules: QUICK_RULES }, ADMIN);
    const file = await exportAll();
    expect(file).toMatchObject({ app: "sr-cricket", version: 3 });
    expect(file.data.teams).toHaveLength(2);
    expect(file.data.players).toHaveLength(4);
    expect(file.data.matches).toHaveLength(1);
    const text = JSON.stringify(file);
    expect(text).not.toMatch(/passwordHash|tokenHash|usernameLower|appliedEventIds/);
    expect(Object.keys(file.data).sort()).toEqual(["matches", "players", "teams", "tournaments"]);
  });
});
