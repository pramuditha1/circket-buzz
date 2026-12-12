import type { Player, Team, TeamInput, TeamPatch } from "@/contracts/models";
import { cols } from "@/db/collections";
import { newId } from "@/db/ids";
import type { TeamDoc } from "@/db/types";
import { suggestShortName } from "@/domain/defaults";
import type { PlayerRole } from "@/domain/types";
import { TEAM_ICON_KEYS } from "@/lib/team-icon-keys";
import { TEAM_COLOURS } from "@/lib/palette";
import { forgetTeams } from "@/server/public/cache";
import { ConflictError, assert } from "./errors";
import { toPlayer, toTeam } from "./mappers";
import { assertNamesFreeInTeam, assertNotPlayingLive, cleanName, newPlayerDoc, nextPosition } from "./players";

async function playerIdsByTeam(teamIds: string[]): Promise<Map<string, string[]>> {
  const { players } = await cols();
  const docs = await players
    .find({ teamId: { $in: teamIds }, archived: { $ne: true } }, { projection: { _id: 1, teamId: 1, position: 1, nameLower: 1 } })
    .toArray();
  docs.sort((a, b) => a.position - b.position || a.nameLower.localeCompare(b.nameLower));
  const out = new Map<string, string[]>(teamIds.map((id) => [id, []]));
  for (const d of docs) out.get(d.teamId as string)?.push(d._id);
  return out;
}

export async function listTeams(opts: { includeArchived?: boolean } = {}): Promise<Team[]> {
  const { teams } = await cols();
  const docs = await teams.find(opts.includeArchived ? {} : { archived: { $ne: true } }).sort({ nameLower: 1 }).toArray();
  const ids = await playerIdsByTeam(docs.map((d) => d._id));
  return docs.map((d) => toTeam(d, ids.get(d._id) ?? []));
}

export async function getTeam(id: string): Promise<Team | null> {
  const { teams } = await cols();
  const d = await teams.findOne({ _id: id });
  if (!d) return null;
  return toTeam(d, (await playerIdsByTeam([id])).get(id) ?? []);
}

export async function getTeamsByIds(ids: string[]): Promise<Team[]> {
  if (ids.length === 0) return [];
  const { teams } = await cols();
  const docs = await teams.find({ _id: { $in: ids } }).toArray();
  const pids = await playerIdsByTeam(docs.map((d) => d._id));
  const byId = new Map(docs.map((d) => [d._id, d]));
  return ids.map((id) => byId.get(id)).filter((d): d is TeamDoc => !!d).map((d) => toTeam(d, pids.get(d._id) ?? []));
}

/** A team with its players in list order (admin team page). */
export async function getTeamWithPlayers(id: string): Promise<{ team: Team; players: Player[] } | null> {
  const { teams, players } = await cols();
  const d = await teams.findOne({ _id: id });
  if (!d) return null;
  const ps = await players.find({ teamId: id, archived: { $ne: true } }).toArray();
  ps.sort((a, b) => a.position - b.position || a.nameLower.localeCompare(b.nameLower));
  return { team: toTeam(d, ps.map((p) => p._id)), players: ps.map(toPlayer) };
}

export function newTeamDoc(input: TeamInput, now = new Date()): TeamDoc {
  const name = cleanName(input.name);
  assert(name, "Team name is required.");
  const count = TEAM_COLOURS.length;
  const hash = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  return {
    _id: newId(),
    name,
    nameLower: name.toLowerCase(),
    shortName: (input.shortName?.trim() || suggestShortName(name)).toUpperCase().slice(0, 4),
    colour: input.colour || TEAM_COLOURS[hash % count].key,
    icon: input.icon || TEAM_ICON_KEYS[hash % TEAM_ICON_KEYS.length],
    logoUrl: input.logoUrl ?? null,
    posterUrl: input.posterUrl ?? null,
    captainId: null,
    keeperId: null,
    archived: false,
    createdAt: now,
    updatedAt: now,
  };
}

export async function createTeam(input: TeamInput): Promise<Team> {
  const { teams } = await cols();
  const doc = newTeamDoc(input);
  assert(!(await teams.findOne({ nameLower: doc.nameLower }, { projection: { _id: 1 } })), `There is already a team called ${doc.name}.`);
  await teams.insertOne(doc);
  forgetTeams();
  return toTeam(doc, []);
}

/** A rename is copied into the side names of its matches (bumping their versions). */
export async function updateTeam(id: string, patch: TeamPatch): Promise<Team> {
  const { teams, matches } = await cols();
  const cur = await teams.findOne({ _id: id });
  assert(cur, "That team was not found.");
  const set: Partial<TeamDoc> = { updatedAt: new Date() };
  if (patch.name !== undefined) {
    const name = cleanName(patch.name);
    assert(name, "Team name is required.");
    if (name.toLowerCase() !== cur.nameLower) {
      assert(!(await teams.findOne({ nameLower: name.toLowerCase() }, { projection: { _id: 1 } })), `There is already a team called ${name}.`);
    }
    set.name = name;
    set.nameLower = name.toLowerCase();
  }
  if (patch.shortName !== undefined) set.shortName = (patch.shortName.trim() || suggestShortName(set.name ?? cur.name)).toUpperCase().slice(0, 4);
  if (patch.colour !== undefined) set.colour = patch.colour;
  if (patch.icon !== undefined) set.icon = patch.icon;
  if (patch.logoUrl !== undefined) set.logoUrl = patch.logoUrl ?? null;
  if (patch.posterUrl !== undefined) set.posterUrl = patch.posterUrl ?? null;
  if (patch.archived !== undefined) set.archived = patch.archived;
  const after = await teams.findOneAndUpdate({ _id: id }, { $set: set }, { returnDocument: "after" });
  assert(after, "That team was not found.");
  if (set.name && set.name !== cur.name) {
    const now = new Date();
    const live: ("live" | "innings-break")[] = ["live", "innings-break"];
    for (const side of ["sideA", "sideB"] as const) {
      // Live matches keep their version (see updatePlayer).
      await matches.updateMany({ [`${side}.teamId`]: id, status: { $nin: live } }, { $set: { [`${side}.name`]: set.name, updatedAt: now }, $inc: { version: 1 } });
      await matches.updateMany({ [`${side}.teamId`]: id, status: { $in: live } }, { $set: { [`${side}.name`]: set.name } });
    }
  }
  forgetTeams();
  return toTeam(after, (await playerIdsByTeam([id])).get(id) ?? []);
}

async function isTeamUsed(id: string): Promise<boolean> {
  const { tournaments, matches } = await cols();
  if (await tournaments.findOne({ teamIds: id }, { projection: { _id: 1 } })) return true;
  return !!(await matches.findOne({ $or: [{ "sideA.teamId": id }, { "sideB.teamId": id }] }, { projection: { _id: 1 } }));
}

/** Archived when any tournament or match uses it; otherwise deleted (its players become team-less). */
export async function removeTeam(id: string): Promise<"deleted" | "archived"> {
  const { teams, players } = await cols();
  const cur = await teams.findOne({ _id: id });
  assert(cur, "That team was not found.");
  forgetTeams();
  if (await isTeamUsed(id)) {
    await teams.updateOne({ _id: id }, { $set: { archived: true, updatedAt: new Date() } });
    return "archived";
  }
  await players.updateMany({ teamId: id }, { $set: { teamId: null, updatedAt: new Date() } });
  await teams.deleteOne({ _id: id });
  return "deleted";
}

async function toggleRole(teamId: string, playerId: string, field: "captainId" | "keeperId"): Promise<Team> {
  const { teams, players } = await cols();
  const team = await teams.findOne({ _id: teamId });
  assert(team, "That team was not found.");
  const p = await players.findOne({ _id: playerId }, { projection: { teamId: 1 } });
  assert(p && p.teamId === teamId, "That player is not in this team.");
  const next = team[field] === playerId ? null : playerId;
  await teams.updateOne({ _id: teamId }, { $set: { [field]: next, updatedAt: new Date() } });
  return (await getTeam(teamId)) as Team;
}

export const toggleCaptain = (teamId: string, playerId: string) => toggleRole(teamId, playerId, "captainId");
export const toggleKeeper = (teamId: string, playerId: string) => toggleRole(teamId, playerId, "keeperId");

/** Adds new players at the end of the team list. */
export async function createPlayersInTeam(teamId: string, names: string[], opts: { role?: PlayerRole } = {}): Promise<Player[]> {
  const { teams, players } = await cols();
  assert(await teams.findOne({ _id: teamId }, { projection: { _id: 1 } }), "That team was not found.");
  const clean = names.map(cleanName).filter(Boolean);
  assert(clean.length > 0, "Type at least one name.");
  await assertNamesFreeInTeam(teamId, clean);
  let pos = await nextPosition(teamId);
  const now = new Date();
  const docs = clean.map((name) => newPlayerDoc({ name, teamId, role: opts.role }, pos++, now));
  await players.insertMany(docs);
  return docs.map(toPlayer);
}

async function clearRolesOf(teamId: string, playerId: string): Promise<void> {
  const { teams } = await cols();
  const now = new Date();
  await teams.updateOne({ _id: teamId, captainId: playerId }, { $set: { captainId: null, updatedAt: now } });
  await teams.updateOne({ _id: teamId, keeperId: playerId }, { $set: { keeperId: null, updatedAt: now } });
}

/**
 * Puts an existing player into this team. A player in another team is refused with a
 * ConflictError unless `move` is set (one team per player).
 */
export async function addPlayerToTeam(teamId: string, playerId: string, opts: { move?: boolean } = {}): Promise<{ movedFrom: string | null }> {
  const { teams, players } = await cols();
  assert(await teams.findOne({ _id: teamId }, { projection: { _id: 1 } }), "That team was not found.");
  const p = await players.findOne({ _id: playerId });
  assert(p, "That player was not found.");
  if (p.teamId === teamId) {
    if (p.archived) await players.updateOne({ _id: playerId }, { $set: { archived: false, updatedAt: new Date() } });
    return { movedFrom: null };
  }
  if (p.teamId && !opts.move) {
    const other = await teams.findOne({ _id: p.teamId }, { projection: { name: 1 } });
    throw new ConflictError(`${p.name} is already in ${other?.name ?? "another team"}.`);
  }
  await assertNamesFreeInTeam(teamId, [p.name], playerId);
  await assertNotPlayingLive(playerId, p.name);
  const from = p.teamId;
  if (from) await clearRolesOf(from, playerId);
  // Guard on the old teamId so two concurrent moves can't both succeed.
  const r = await players.updateOne(
    { _id: playerId, teamId: from },
    { $set: { teamId, position: await nextPosition(teamId), archived: false, updatedAt: new Date() } },
  );
  assert(r.matchedCount === 1, "That player was just changed by someone else. Please try again.");
  return { movedFrom: from };
}

export async function removePlayerFromTeam(teamId: string, playerId: string): Promise<void> {
  const { players } = await cols();
  const p = await players.findOne({ _id: playerId, teamId }, { projection: { name: 1 } });
  assert(p, "That player is not in this team.");
  await assertNotPlayingLive(playerId, p.name);
  const r = await players.updateOne({ _id: playerId, teamId }, { $set: { teamId: null, updatedAt: new Date() } });
  assert(r.matchedCount === 1, "That player is not in this team.");
  await clearRolesOf(teamId, playerId);
}

export async function reorderTeam(teamId: string, playerIds: string[]): Promise<void> {
  const { players } = await cols();
  const now = new Date();
  const ops = playerIds.map((id, i) => ({
    updateOne: { filter: { _id: id, teamId }, update: { $set: { position: i, updatedAt: now } } },
  }));
  if (ops.length) await players.bulkWrite(ops, { ordered: false });
}
