import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/data/db";
import {
  BackupError,
  clearAllData,
  createBackup,
  parseBackup,
  restoreBackup,
} from "@/data/backup";
import {
  createPlayer,
  createPlayers,
  nextRole,
  parseNameList,
  removePlayer,
  updatePlayer,
} from "@/data/repositories/players";
import {
  addToSquad,
  createPlayersInSquad,
  createTeam,
  removeFromSquad,
  removeTeam,
  toggleCaptain,
  toggleKeeper,
} from "@/data/repositories/teams";
import { defaultMatchRules, suggestShortName } from "@/domain/defaults";
import type { Match } from "@/domain/types";

beforeEach(async () => {
  await clearAllData();
});

describe("players", () => {
  it("creates players with trimmed names and sensible defaults", async () => {
    const p = await createPlayer({ name: "  Kumar   Sangakkara " });
    expect(p.name).toBe("Kumar Sangakkara");
    expect(p.role).toBe("allrounder");
    expect(p.archived).toBe(false);
    expect(await db.players.count()).toBe(1);
  });

  it("rejects empty names", async () => {
    await expect(createPlayer({ name: "   " })).rejects.toThrow();
  });

  it("parses pasted name lists: bullets, numbering, commas, duplicates", () => {
    expect(parseNameList("1. Mahela\n- Sanga\n• Murali, Vaas;Mahela\n\n")).toEqual([
      "Mahela",
      "Sanga",
      "Murali",
      "Vaas",
    ]);
  });

  it("cycles roles", () => {
    expect(nextRole("batter")).toBe("bowler");
    expect(nextRole("keeper")).toBe("batter");
  });

  it("deletes unused players and removes them from squads", async () => {
    const team = await createTeam({ name: "Lions" });
    const [p] = await createPlayersInSquad(team.id, ["Dilshan"]);
    await toggleCaptain(team.id, p.id);
    expect(await removePlayer(p.id)).toBe("deleted");
    const t = await db.teams.get(team.id);
    expect(t?.playerIds).toEqual([]);
    expect(t?.captainId).toBeUndefined();
  });

  it("archives players who have played a match (keeps stats)", async () => {
    const p = await createPlayer({ name: "Jayasuriya" });
    const ts = new Date().toISOString();
    const match: Match = {
      id: "m1",
      stage: "friendly",
      round: 1,
      order: 1,
      rules: defaultMatchRules(),
      status: "completed",
      playingXI: { t1: [p.id] },
      createdAt: ts,
      updatedAt: ts,
    };
    await db.matches.add(match);
    expect(await removePlayer(p.id)).toBe("archived");
    expect((await db.players.get(p.id))?.archived).toBe(true);
  });
});

describe("teams", () => {
  it("suggests short names", () => {
    expect(suggestShortName("Royal Lions")).toBe("RLI");
    expect(suggestShortName("Tigers")).toBe("TIG");
    expect(suggestShortName("Colombo Super Kings")).toBe("CSK");
  });

  it("builds a squad, toggles captain/keeper, removing clears roles", async () => {
    const team = await createTeam({ name: "Royal Lions" });
    expect(team.shortName).toBe("RLI");
    const p = await createPlayer({ name: "Kusal" });
    await addToSquad(team.id, p.id);
    await addToSquad(team.id, p.id); // idempotent
    await toggleKeeper(team.id, p.id);
    await toggleCaptain(team.id, p.id);
    let t = await db.teams.get(team.id);
    expect(t?.playerIds).toEqual([p.id]);
    expect(t?.keeperId).toBe(p.id);
    expect(t?.captainId).toBe(p.id);
    await toggleCaptain(team.id, p.id); // tap again clears
    t = await db.teams.get(team.id);
    expect(t?.captainId).toBeUndefined();
    await removeFromSquad(team.id, p.id);
    t = await db.teams.get(team.id);
    expect(t?.playerIds).toEqual([]);
    expect(t?.keeperId).toBeUndefined();
  });

  it("deletes unused teams but archives teams in a tournament", async () => {
    const a = await createTeam({ name: "A" });
    const b = await createTeam({ name: "B" });
    expect(await removeTeam(a.id)).toBe("deleted");
    const ts = new Date().toISOString();
    await db.tournaments.add({
      id: "t1",
      name: "Cup",
      format: "league",
      rules: defaultMatchRules(),
      points: { win: 2, tie: 1, noResult: 1, loss: 0 },
      teamIds: [b.id],
      doubleRoundRobin: false,
      status: "draft",
      createdAt: ts,
      updatedAt: ts,
    });
    expect(await removeTeam(b.id)).toBe("archived");
  });
});

describe("backup", () => {
  it("round-trips: export → wipe → import(replace) gives identical data", async () => {
    const team = await createTeam({ name: "Sea Eagles" });
    await createPlayersInSquad(team.id, ["Ann", "Ben", "Cat"]);
    await createPlayers(["Dan"]);
    const before = await createBackup();
    expect(before.counts.players).toBe(4);

    const text = JSON.stringify(before);
    await clearAllData();
    expect(await db.players.count()).toBe(0);

    const parsed = parseBackup(text);
    const summary = await restoreBackup(parsed, "replace");
    expect(summary.written.players).toBe(4);
    const after = await createBackup();
    const strip = (d: typeof before.data) => ({ ...d, meta: [] });
    expect(strip(after.data)).toEqual(strip(before.data));
    // Restoring marks the device as backed up at the file's export time.
    expect((await db.meta.get("lastBackupAt"))?.value).toBe(before.exportedAt);
  });

  it("merge keeps the newer copy of each record and adds new ones", async () => {
    const p = await createPlayer({ name: "Old name" });
    const backup = await createBackup();

    // Local edit after the backup → local is newer and must win.
    await new Promise((r) => setTimeout(r, 5));
    await updatePlayer(p.id, { name: "Local newer" });

    // Backup also contains a brand-new player.
    const ts = new Date().toISOString();
    backup.data.players.push({
      id: "new-1",
      name: "From other device",
      role: "batter",
      battingHand: "left",
      bowlingStyle: "none",
      archived: false,
      createdAt: ts,
      updatedAt: ts,
    });

    const summary = await restoreBackup(parseBackup(JSON.stringify(backup)), "merge");
    expect(summary.written.players).toBe(1);
    expect(summary.skipped.players).toBe(1);
    expect((await db.players.get(p.id))?.name).toBe("Local newer");
    expect((await db.players.get("new-1"))?.name).toBe("From other device");
  });

  it("rejects non-backup and damaged files with friendly errors", () => {
    expect(() => parseBackup("not json")).toThrow(BackupError);
    expect(() => parseBackup(JSON.stringify({ hello: 1 }))).toThrow(/isn't a Crease backup/);
    expect(() =>
      parseBackup(
        JSON.stringify({
          app: "crease",
          schemaVersion: 1,
          exportedAt: "x",
          data: { players: [{ id: "1" }] },
        }),
      ),
    ).toThrow(/damaged/);
    expect(() =>
      parseBackup(JSON.stringify({ app: "crease", schemaVersion: 999, exportedAt: "x", data: {} })),
    ).toThrow(/newer version/);
  });
});
