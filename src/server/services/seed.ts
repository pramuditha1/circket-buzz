/**
 * Idempotent initial data (npm run db:seed; never run by the build). Upserts by `seedKey` with
 * insert-if-missing semantics: never duplicates, never deletes, never overwrites admin edits.
 */
import { cols } from "@/db/collections";
import { ensureIndexes } from "@/db/indexes";
import { getDb } from "@/db/mongo";
import { newId } from "@/db/ids";
import type { PlayerDoc, TeamDoc, TournamentDoc } from "@/db/types";
import { DEFAULT_POINTS, defaultMatchRules } from "@/domain/defaults";
import { SEED_TEAMS, SEED_TOURNAMENTS, SEED_VERSION, slugify } from "./seed-data";

export interface SeedResult {
  /** Docs inserted by this run. */
  teams: number;
  players: number;
  tournaments: number;
  skipped: boolean;
  notes: string[];
}

export async function seedInitialData(opts: { force?: boolean } = {}): Promise<SeedResult> {
  const db = await getDb();
  await ensureIndexes(db);
  const { teams, players, tournaments, settings, users } = await cols();
  const notes: string[] = [];
  if (!opts.force && (await settings.findOne({ _id: "seed" }))) {
    return { teams: 0, players: 0, tournaments: 0, skipped: true, notes: ["Already seeded (use --force to add anything missing)."] };
  }
  const now = new Date();
  let teamCount = 0;
  let playerCount = 0;
  let tournamentCount = 0;
  const teamIdBySlug = new Map<string, string>();

  for (const t of SEED_TEAMS) {
    const seedKey = `team:${t.slug}`;
    const doc: TeamDoc = {
      _id: newId(),
      name: t.name,
      nameLower: t.name.toLowerCase(),
      shortName: t.shortName,
      colour: t.colour,
      icon: t.icon,
      logoUrl: `/teams/logos/${t.slug}.webp`,
      posterUrl: `/teams/posters/${t.slug}.webp`,
      captainId: null,
      keeperId: null,
      archived: false,
      seedKey,
      createdAt: now,
      updatedAt: now,
    };
    let inserted = false;
    try {
      const r = await teams.updateOne({ seedKey }, { $setOnInsert: doc }, { upsert: true });
      inserted = r.upsertedCount === 1;
    } catch (e) {
      if ((e as { code?: number }).code !== 11000) throw e;
      // A team with this name was created by hand: use it as is, don't add players to it.
      const existing = await teams.findOne({ nameLower: doc.nameLower }, { projection: { _id: 1 } });
      if (existing) {
        teamIdBySlug.set(t.slug, existing._id);
        notes.push(`${t.name} already exists (not seeded); left unchanged.`);
      }
      continue;
    }
    const team = await teams.findOne({ seedKey }, { projection: { _id: 1 } });
    if (!team) continue;
    teamIdBySlug.set(t.slug, team._id);
    if (inserted) teamCount++;

    for (const [i, name] of t.players.entries()) {
      const pKey = `player:${t.slug}:${slugify(name)}`;
      const p: PlayerDoc = {
        _id: newId(),
        name,
        nameLower: name.toLowerCase(),
        teamId: team._id,
        position: i,
        role: "allrounder",
        battingHand: "right",
        bowlingStyle: "none",
        jerseyNo: null,
        isGuest: false,
        archived: false,
        seedKey: pKey,
        createdAt: now,
        updatedAt: now,
      };
      const r = await players.updateOne({ seedKey: pKey }, { $setOnInsert: p }, { upsert: true });
      if (r.upsertedCount) playerCount++;
    }
    if (inserted && t.captain) {
      const cap = await players.findOne({ seedKey: `player:${t.slug}:${slugify(t.captain)}` }, { projection: { _id: 1 } });
      if (cap) await teams.updateOne({ _id: team._id, captainId: null }, { $set: { captainId: cap._id } });
    }
  }

  const superUser = await users.findOne({ isSuper: true }, { projection: { _id: 1 } });
  for (const tr of SEED_TOURNAMENTS) {
    const seedKey = `tournament:${tr.slug}`;
    const doc: TournamentDoc = {
      _id: newId(),
      name: tr.name,
      venue: null,
      startDate: null,
      status: "draft",
      rules: defaultMatchRules(6, 8),
      points: { ...DEFAULT_POINTS },
      teamIds: tr.teams.map((s) => teamIdBySlug.get(s)).filter((x): x is string => !!x),
      groups: [],
      nextMatchNo: 1,
      createdBy: superUser?._id ?? "seed",
      seedKey,
      createdAt: now,
      updatedAt: now,
    };
    const r = await tournaments.updateOne({ seedKey }, { $setOnInsert: doc }, { upsert: true });
    if (r.upsertedCount) tournamentCount++;
  }

  await settings.updateOne({ _id: "seed" }, { $set: { doneAt: now, seedVersion: SEED_VERSION } }, { upsert: true });
  return { teams: teamCount, players: playerCount, tournaments: tournamentCount, skipped: false, notes };
}
