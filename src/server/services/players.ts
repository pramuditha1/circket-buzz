import type { Player, PlayerInput, PlayerPatch } from "@/contracts/models";
import { cols } from "@/db/collections";
import { newId } from "@/db/ids";
import type { PlayerDoc } from "@/db/types";
import { UserError, assert } from "./errors";
import { toPlayer } from "./mappers";

const LIVE: ("live" | "innings-break")[] = ["live", "innings-break"];

export function cleanName(name: string): string {
  return name.replace(/\s+/g, " ").trim();
}

/** Split pasted text (one per line, or comma separated) into unique, non-empty names. */
export function parseNameList(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/[\n,;]+/)) {
    const name = cleanName(raw.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, ""));
    const key = name.toLowerCase();
    if (name && !seen.has(key)) {
      seen.add(key);
      out.push(name);
    }
  }
  return out;
}

export async function listPlayers(opts: { includeArchived?: boolean; teamId?: string | null } = {}): Promise<Player[]> {
  const { players } = await cols();
  const filter: Record<string, unknown> = {};
  if (!opts.includeArchived) filter.archived = { $ne: true };
  if (opts.teamId !== undefined) filter.teamId = opts.teamId;
  const docs = await players.find(filter).toArray();
  return docs
    .sort((a, b) => (a.teamId ?? "").localeCompare(b.teamId ?? "") || a.position - b.position || a.nameLower.localeCompare(b.nameLower))
    .map(toPlayer);
}

export async function getPlayer(id: string): Promise<Player | null> {
  const { players } = await cols();
  const d = await players.findOne({ _id: id });
  return d ? toPlayer(d) : null;
}

export async function getPlayersByIds(ids: string[]): Promise<Player[]> {
  if (ids.length === 0) return [];
  const { players } = await cols();
  const docs = await players.find({ _id: { $in: ids } }).toArray();
  const byId = new Map(docs.map((d) => [d._id, d]));
  return ids.map((id) => byId.get(id)).filter((d): d is PlayerDoc => !!d).map(toPlayer);
}

export async function nextPosition(teamId: string): Promise<number> {
  const { players } = await cols();
  const last = await players.find({ teamId }).sort({ position: -1 }).limit(1).toArray();
  return last.length ? last[0].position + 1 : 0;
}

/**
 * R-ENT-05 / AC-08: two players in the SAME team can't share a name (case-insensitive, trimmed).
 * Different teams may ("Thanura" in Ninjas and "Thanura (F)" in Stars are different people).
 * Also refuses the same name twice in one pasted list.
 */
export async function assertNamesFreeInTeam(teamId: string, names: string[], exceptPlayerId?: string): Promise<void> {
  const seen = new Set<string>();
  for (const n of names) {
    const key = cleanName(n).toLowerCase();
    if (seen.has(key)) throw new UserError(`"${cleanName(n)}" is in the list twice.`);
    seen.add(key);
  }
  if (!seen.size) return;
  const { players } = await cols();
  const clash = await players.findOne(
    { teamId, archived: { $ne: true }, nameLower: { $in: [...seen] }, ...(exceptPlayerId ? { _id: { $ne: exceptPlayerId } } : {}) },
    { projection: { name: 1 } },
  );
  if (clash) throw new UserError(`"${clash.name}" is already in this team.`);
}

/**
 * QA B2 / AC-09: a player in the playing list (or substitutes) of a live match can't change
 * team or be removed until that match ends. `playerNames` holds everyone listed in a match.
 */
export async function assertNotPlayingLive(playerId: string, name: string): Promise<void> {
  const { matches } = await cols();
  const m = await matches.findOne(
    { status: { $in: LIVE }, [`playerNames.${playerId}`]: { $exists: true } },
    { projection: { matchNo: 1, playingXi: 1, substitutes: 1 } },
  );
  if (!m) return;
  const listed = [...Object.values(m.playingXi ?? {}), ...Object.values(m.substitutes ?? {})].some((l) => l.includes(playerId));
  if (!listed) return;
  throw new UserError(`${name} is playing in ${m.matchNo ? `Match ${m.matchNo}` : "a live friendly"} right now. Try again after that match.`);
}

export function newPlayerDoc(input: PlayerInput, position: number, now = new Date()): PlayerDoc {
  const name = cleanName(input.name);
  assert(name, "Player name is required.");
  return {
    _id: newId(),
    name,
    nameLower: name.toLowerCase(),
    teamId: input.teamId ?? null,
    position,
    role: input.role ?? "allrounder",
    battingHand: input.battingHand ?? "right",
    bowlingStyle: input.bowlingStyle ?? "none",
    jerseyNo: input.jerseyNo ?? null,
    isGuest: input.isGuest === true,
    archived: false,
    createdAt: now,
    updatedAt: now,
  };
}

export async function createPlayer(input: PlayerInput): Promise<Player> {
  const { players, teams } = await cols();
  if (input.teamId) {
    assert(await teams.findOne({ _id: input.teamId }, { projection: { _id: 1 } }), "That team was not found.");
    await assertNamesFreeInTeam(input.teamId, [input.name]);
  }
  const doc = newPlayerDoc(input, input.teamId ? await nextPosition(input.teamId) : 0);
  await players.insertOne(doc);
  return toPlayer(doc);
}

/** A rename is copied into every match that has this player (`playerNames`), bumping its version. */
export async function updatePlayer(id: string, patch: PlayerPatch): Promise<Player> {
  const { players, matches } = await cols();
  const cur = await players.findOne({ _id: id });
  assert(cur, "That player was not found.");
  const set: Partial<PlayerDoc> = { updatedAt: new Date() };
  if (patch.name !== undefined) {
    const name = cleanName(patch.name);
    assert(name, "Player name is required.");
    if (cur.teamId && name.toLowerCase() !== cur.nameLower) await assertNamesFreeInTeam(cur.teamId, [name], id);
    set.name = name;
    set.nameLower = name.toLowerCase();
  }
  if (patch.role !== undefined) set.role = patch.role;
  if (patch.battingHand !== undefined) set.battingHand = patch.battingHand;
  if (patch.bowlingStyle !== undefined) set.bowlingStyle = patch.bowlingStyle;
  if (patch.jerseyNo !== undefined) set.jerseyNo = patch.jerseyNo ?? null;
  if (patch.isGuest !== undefined) set.isGuest = patch.isGuest;
  if (patch.archived !== undefined) set.archived = patch.archived;
  const after = await players.findOneAndUpdate({ _id: id }, { $set: set }, { returnDocument: "after" });
  assert(after, "That player was not found.");
  if (set.name && set.name !== cur.name) {
    // Live matches keep their version (a bump would look like "scored on another phone" to the
    // scorer); their next ball bumps it and guests see the new name then.
    const key = `playerNames.${id}`;
    const now = new Date();
    await matches.updateMany({ [key]: { $exists: true }, status: { $nin: LIVE } }, { $set: { [key]: set.name, updatedAt: now }, $inc: { version: 1 } });
    await matches.updateMany({ [key]: { $exists: true }, status: { $in: LIVE } }, { $set: { [key]: set.name } });
  }
  return toPlayer(after);
}

async function isPlayerUsed(id: string): Promise<boolean> {
  const { matches } = await cols();
  return !!(await matches.findOne({ [`playerNames.${id}`]: { $exists: true } }, { projection: { _id: 1 } }));
}

/** Deleted if the player never played; archived (kept for scorecards) otherwise. */
export async function removePlayer(id: string): Promise<"deleted" | "archived"> {
  const { players, teams } = await cols();
  const cur = await players.findOne({ _id: id });
  assert(cur, "That player was not found.");
  await assertNotPlayingLive(id, cur.name);
  if (cur.teamId) {
    await teams.updateOne({ _id: cur.teamId, captainId: id }, { $set: { captainId: null, updatedAt: new Date() } });
    await teams.updateOne({ _id: cur.teamId, keeperId: id }, { $set: { keeperId: null, updatedAt: new Date() } });
  }
  if (await isPlayerUsed(id)) {
    await players.updateOne({ _id: id }, { $set: { archived: true, updatedAt: new Date() } });
    return "archived";
  }
  await players.deleteOne({ _id: id });
  return "deleted";
}
