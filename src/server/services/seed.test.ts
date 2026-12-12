import { describe, expect, it } from "vitest";
import { setupTestDb } from "@/test/db";
import { cols } from "@/db/collections";
import { seedInitialData } from "./seed";
import { SEED_TEAMS } from "./seed-data";
import { updateTeam } from "./teams";
import { removePlayer } from "./players";

setupTestDb();

async function counts() {
  const { teams, players, tournaments, matches } = await cols();
  return {
    teams: await teams.countDocuments(),
    players: await players.countDocuments(),
    tournaments: await tournaments.countDocuments(),
    matches: await matches.countDocuments(),
  };
}

describe("seed", () => {
  it("seeds the 9 teams, their players and 3 tournaments; idempotent and never overwrites edits", async () => {
    const r1 = await seedInitialData();
    const totalPlayers = SEED_TEAMS.reduce((n, t) => n + t.players.length, 0);
    expect(r1).toMatchObject({ teams: 9, players: totalPlayers, tournaments: 3, skipped: false });
    const c1 = await counts();
    expect(c1).toEqual({ teams: 9, players: totalPlayers, tournaments: 3, matches: 0 });

    const { teams, players, tournaments } = await cols();
    const kings = (await teams.findOne({ seedKey: "team:kings" }))!;
    expect(kings).toMatchObject({ name: "SR Kings", shortName: "KIN", colour: "gold", logoUrl: "/teams/logos/kings.webp", posterUrl: "/teams/posters/kings.webp" });
    const mangala = (await players.findOne({ seedKey: "player:kings:mangala" }))!;
    expect(kings.captainId).toBe(mangala._id);
    const kingsPlayers = await players.find({ teamId: kings._id }).sort({ position: 1 }).toArray();
    expect(kingsPlayers.map((p) => p.name)).toEqual(SEED_TEAMS.find((t) => t.slug === "kings")!.players);
    expect((await teams.findOne({ seedKey: "team:stars" }))!.captainId).toBeNull();
    const kids = (await tournaments.findOne({ seedKey: "tournament:kids" }))!;
    expect(kids).toMatchObject({ name: "SR League - Kids", status: "draft", nextMatchNo: 1 });
    expect(kids.rules).toMatchObject({ oversPerInnings: 6, playersPerSide: 8, maxOversPerBowler: 2, wideRuns: 1, noBallRuns: 1, freeHit: true, lastManStands: false });
    expect(kids.teamIds).toHaveLength(4);
    // "Thanura (F)" (Stars) and "Thanura" (Ninjas) are different people
    expect(await players.countDocuments({ nameLower: { $regex: /^thanura/ } })).toBe(2);

    // second run without force: skipped
    expect((await seedInitialData()).skipped).toBe(true);
    // admin edits survive a forced re-run; a deliberately removed player comes back only with --force
    await updateTeam(kings._id, { name: "SR Kings XI", colour: "red" });
    await removePlayer(kingsPlayers[7]._id);
    const r3 = await seedInitialData({ force: true });
    expect(r3).toMatchObject({ teams: 0, tournaments: 0, players: 1 });
    expect(await counts()).toEqual(c1);
    expect((await teams.findOne({ _id: kings._id }))!).toMatchObject({ name: "SR Kings XI", colour: "red" });
    const r4 = await seedInitialData({ force: true });
    expect(r4).toMatchObject({ teams: 0, players: 0, tournaments: 0 });
    expect(await counts()).toEqual(c1);
  });
});
