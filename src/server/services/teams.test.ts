import { describe, expect, it } from "vitest";
import { setupTestDb } from "@/test/db";
import { ADMIN, teamWithPlayers } from "@/test/factory";
import { ConflictError } from "./errors";
import { createPlayer, getPlayer, listPlayers, removePlayer, updatePlayer } from "./players";
import {
  addPlayerToTeam,
  createPlayersInTeam,
  createTeam,
  getTeam,
  listTeams,
  removePlayerFromTeam,
  removeTeam,
  reorderTeam,
  toggleCaptain,
  toggleKeeper,
  updateTeam,
} from "./teams";
import { createTournament } from "./tournaments";
import { defaultMatchRules } from "@/domain/defaults";

setupTestDb();

describe("teams and players", () => {
  it("creates a team with a short name, players in order, captain and keeper", async () => {
    const t = await createTeam({ name: "  SR   Stars " });
    expect(t).toMatchObject({ name: "SR Stars", shortName: "SST", captainId: null, logoUrl: null });
    const ps = await createPlayersInTeam(t.id, ["Kasun", "Wasantha", "Gayan"]);
    expect((await getTeam(t.id))!.playerIds).toEqual(ps.map((p) => p.id));
    await toggleCaptain(t.id, ps[1].id);
    await toggleKeeper(t.id, ps[2].id);
    expect(await getTeam(t.id)).toMatchObject({ captainId: ps[1].id, keeperId: ps[2].id });
    await toggleCaptain(t.id, ps[1].id);
    expect((await getTeam(t.id))!.captainId).toBeNull();
    await reorderTeam(t.id, [ps[2].id, ps[0].id, ps[1].id]);
    expect((await getTeam(t.id))!.playerIds).toEqual([ps[2].id, ps[0].id, ps[1].id]);
    await expect(createTeam({ name: "sr stars" })).rejects.toThrow(/already a team/);
  });

  it("one team per player: refuses without move, moves with move", async () => {
    const a = await teamWithPlayers("Kings", 2);
    const b = await teamWithPlayers("Legends", 2);
    await toggleCaptain(a.id, a.players[0]);
    await expect(addPlayerToTeam(b.id, a.players[0])).rejects.toBeInstanceOf(ConflictError);
    await expect(addPlayerToTeam(b.id, a.players[0])).rejects.toThrow(/already in Kings/);
    expect(await addPlayerToTeam(b.id, a.players[0], { move: true })).toEqual({ movedFrom: a.id });
    expect((await getPlayer(a.players[0]))!.teamId).toBe(b.id);
    const ta = (await getTeam(a.id))!;
    expect(ta.captainId).toBeNull();
    expect(ta.playerIds).toEqual([a.players[1]]);
    expect((await getTeam(b.id))!.playerIds).toEqual([...b.players, a.players[0]]);
    // a free player joins without move
    const free = await createPlayer({ name: "Guest" });
    expect(await addPlayerToTeam(a.id, free.id)).toEqual({ movedFrom: null });
    await removePlayerFromTeam(a.id, free.id);
    expect((await getPlayer(free.id))!.teamId).toBeNull();
  });

  it("removing: unused team is deleted (players freed); used team is archived", async () => {
    const a = await teamWithPlayers("Titans", 2);
    expect(await removeTeam(a.id)).toBe("deleted");
    expect((await listPlayers({ teamId: null })).length).toBe(2);
    const b = await teamWithPlayers("Lions", 2);
    await createTournament({ name: "Mothers", rules: defaultMatchRules(), teamIds: [b.id] }, ADMIN);
    expect(await removeTeam(b.id)).toBe("archived");
    expect((await listTeams()).map((t) => t.name)).not.toContain("Lions");
    expect((await listTeams({ includeArchived: true })).map((t) => t.name)).toContain("Lions");
  });

  it("player rename and remove", async () => {
    const a = await teamWithPlayers("Ninjas", 2);
    const p = await updatePlayer(a.players[0], { name: "Sohan", jerseyNo: 7 });
    expect(p).toMatchObject({ name: "Sohan", jerseyNo: 7, teamId: a.id });
    expect(await removePlayer(a.players[0])).toBe("deleted");
    expect(await getPlayer(a.players[0])).toBeNull();
  });

  it("team rename updates names", async () => {
    const t = await createTeam({ name: "Sharks" });
    const u = await updateTeam(t.id, { name: "SR Sharks", colour: "ocean", logoUrl: "/teams/logos/sharks.webp" });
    expect(u).toMatchObject({ name: "SR Sharks", colour: "ocean", logoUrl: "/teams/logos/sharks.webp" });
  });

  it("AC-08: refuses a duplicate name in the same team (case-insensitive, trimmed); other teams may share it", async () => {
    const ninjas = await createTeam({ name: "SR Ninjas" });
    const stars = await createTeam({ name: "SR Stars" });
    const [thanura] = await createPlayersInTeam(ninjas.id, ["Thanura"]);
    await expect(createPlayersInTeam(ninjas.id, ["Vian", "  thanura "])).rejects.toThrow('"Thanura" is already in this team.');
    await expect(createPlayersInTeam(ninjas.id, ["Vian", "vian"])).rejects.toThrow(/twice/);
    expect((await getTeam(ninjas.id))!.playerIds).toEqual([thanura.id]); // nothing half-added
    await expect(createPlayer({ name: "THANURA", teamId: ninjas.id })).rejects.toThrow(/already in this team/);
    // Different people in different teams
    const [f] = await createPlayersInTeam(stars.id, ["Thanura (F)", "Thanura"]);
    expect(f.name).toBe("Thanura (F)");
    // Moving a same-named player in, or renaming into a clash, is refused too
    const starsThanura = (await listPlayers({ teamId: stars.id })).find((p) => p.name === "Thanura")!;
    await expect(addPlayerToTeam(ninjas.id, starsThanura.id, { move: true })).rejects.toThrow(/already in this team/);
    await expect(updatePlayer(f.id, { name: "thanura" })).rejects.toThrow(/already in this team/);
    await expect(updatePlayer(thanura.id, { name: "Thanura", jerseyNo: 9 })).resolves.toMatchObject({ jerseyNo: 9 });
  });
});
