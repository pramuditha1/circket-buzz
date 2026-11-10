"use server";

/**
 * Server Actions: the only way the UI changes data. Each action validates its
 * input, calls a service, refreshes the current page, and returns a result the
 * UI can show (`{ ok: false, error }` instead of throwing, so messages survive
 * production error redaction).
 */
import { refresh } from "next/cache";
import { z } from "zod";
import { KO_STAGES } from "@/domain/draw-canvas";
import { AGE_GROUP_KEYS, DISMISSAL_KINDS, PLAYER_ROLES, TEAM_CATEGORIES } from "@/domain/types";
import * as backup from "./services/backup";
import { UserError } from "./services/errors";
import * as matchesSvc from "./services/matches";
import * as playersSvc from "./services/players";
import * as teamsSvc from "./services/teams";
import * as tournamentsSvc from "./services/tournaments";

export type ActionResult<T = void> = { ok: true; data: T } | { ok: false; error: string };

async function run<T>(fn: () => Promise<T>, opts: { refresh?: boolean } = { refresh: true }): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    if (opts.refresh !== false) refresh();
    return { ok: true, data };
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Invalid input." };
    console.error("[action error]", e);
    const msg = e instanceof Error ? e.message : String(e);
    if (/ECONNREFUSED|connect/i.test(msg)) return { ok: false, error: "Can't reach the database. Is Postgres running?" };
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

const id = z.uuid();
const name = z.string().trim().min(1, "Name is required.").max(60);
const dob = z.iso.date().nullable().optional();
const gender = z.enum(["male", "female"]).nullable().optional();
const role = z.enum(PLAYER_ROLES);
const category = z.enum(TEAM_CATEGORIES);
const ageGroup = z.enum(AGE_GROUP_KEYS);
const rules = z.object({
  oversPerInnings: z.number().int().min(1).max(50),
  playersPerSide: z.number().int().min(2).max(11),
  maxOversPerBowler: z.number().int().min(1).max(50),
  wideRuns: z.number().int().min(0).max(5),
  noBallRuns: z.number().int().min(0).max(5),
  freeHit: z.boolean(),
  lastManStands: z.boolean(),
});

// ─── Players ────────────────────────────────────────────────────────────────

const playerInput = z.object({
  name,
  role: role.optional(),
  gender,
  dateOfBirth: dob,
  battingHand: z.enum(["right", "left"]).optional(),
  bowlingStyle: z.enum(["none", "pace", "spin"]).optional(),
  jerseyNo: z.number().int().min(0).max(999).nullable().optional(),
});

export async function createPlayerAction(input: z.input<typeof playerInput>) {
  return run(async () => {
    const p = await playersSvc.createPlayer(playerInput.parse(input));
    return { id: p.id, name: p.name };
  });
}

export async function createPlayersAction(names: string[], defaults: { role?: string; gender?: string | null } = {}) {
  return run(async () => {
    const list = z.array(name).max(200).parse(names);
    const r = role.optional().parse(defaults.role);
    const g = gender.parse(defaults.gender);
    return (await playersSvc.createPlayers(list.map((n) => ({ name: n, role: r, gender: g })))).length;
  });
}

export async function updatePlayerAction(playerId: string, patch: Partial<z.input<typeof playerInput>> & { archived?: boolean }) {
  return run(() => playersSvc.updatePlayer(id.parse(playerId), playerInput.partial().extend({ archived: z.boolean().optional() }).parse(patch)));
}

export async function removePlayerAction(playerId: string) {
  return run(() => playersSvc.removePlayer(id.parse(playerId)));
}

// ─── Teams ──────────────────────────────────────────────────────────────────

const teamInput = z.object({
  name,
  shortName: z.string().trim().max(4).optional(),
  colour: z.string().max(20).optional(),
  icon: z.string().max(20).optional(),
  category: category.optional(),
  ageGroup: ageGroup.optional(),
});

export async function createTeamAction(input: z.input<typeof teamInput>) {
  return run(async () => {
    const t = await teamsSvc.createTeam(teamInput.parse(input));
    return { id: t.id, name: t.name };
  });
}

export async function updateTeamAction(teamId: string, patch: Partial<z.input<typeof teamInput>>) {
  return run(() => teamsSvc.updateTeam(id.parse(teamId), teamInput.partial().parse(patch)));
}

export async function removeTeamAction(teamId: string) {
  return run(() => teamsSvc.removeTeam(id.parse(teamId)));
}

export async function addToSquadAction(teamId: string, playerId: string) {
  return run(() => teamsSvc.addToSquad(id.parse(teamId), id.parse(playerId)));
}

export async function removeFromSquadAction(teamId: string, playerId: string) {
  return run(() => teamsSvc.removeFromSquad(id.parse(teamId), id.parse(playerId)));
}

export async function toggleCaptainAction(teamId: string, playerId: string) {
  return run(() => teamsSvc.toggleCaptain(id.parse(teamId), id.parse(playerId)));
}

export async function toggleKeeperAction(teamId: string, playerId: string) {
  return run(() => teamsSvc.toggleKeeper(id.parse(teamId), id.parse(playerId)));
}

export async function createPlayersInSquadAction(teamId: string, names: string[], defaults: { role?: string } = {}) {
  return run(async () => {
    const list = z.array(name).min(1).max(200).parse(names);
    return (await teamsSvc.createPlayersInSquad(id.parse(teamId), list, { role: role.optional().parse(defaults.role) })).length;
  });
}

// ─── Tournaments ────────────────────────────────────────────────────────────

const divisionInput = z.object({
  name: z.string().trim().max(60).optional(),
  category,
  ageGroup,
  teamIds: z.array(id).min(2, "Each division needs at least 2 teams."),
});

const tournamentInput = z.object({
  name,
  venue: z.string().trim().max(80).nullable().optional(),
  startDate: z.iso.date().nullable().optional(),
  ageCutoffDate: z.iso.date().nullable().optional(),
  rules,
  points: z.object({ win: z.number(), tie: z.number(), noResult: z.number(), loss: z.number() }).optional(),
  divisions: z.array(divisionInput).min(1),
});

export async function createTournamentAction(input: z.input<typeof tournamentInput>) {
  return run(async () => (await tournamentsSvc.createTournament(tournamentInput.parse(input))).id);
}

export async function deleteTournamentAction(tournamentId: string) {
  return run(() => tournamentsSvc.deleteTournament(id.parse(tournamentId)));
}

const xy = z.object({ x: z.number().finite(), y: z.number().finite() });
const nodeId = z.string().min(1).max(80);
const handle = z.string().max(20).nullable().optional();
const drawCanvas = z.object({
  version: z.literal(1),
  doubleRoundRobin: z.boolean(),
  nodes: z
    .array(
      z.discriminatedUnion("type", [
        z.object({ id: nodeId, type: z.literal("team"), position: xy, data: z.object({ teamId: id }) }),
        z.object({ id: nodeId, type: z.literal("group"), position: xy, data: z.object({ name: z.string().trim().max(24) }) }),
        z.object({
          id: nodeId,
          type: z.literal("match"),
          position: xy,
          data: z.object({ label: z.string().trim().max(40).optional(), stage: z.enum(KO_STAGES), column: z.number().int().min(0).max(20).optional() }),
        }),
      ]),
    )
    .max(400),
  edges: z.array(z.object({ id: z.string().min(1).max(200), source: nodeId, sourceHandle: handle, target: nodeId, targetHandle: handle })).max(1200),
});

/** Autosave of a draft canvas: no page refresh, so dragging stays smooth. */
export async function saveDrawDraftAction(divisionId: string, canvas: z.input<typeof drawCanvas>) {
  return run(() => tournamentsSvc.saveDrawDraft(id.parse(divisionId), drawCanvas.parse(canvas)), { refresh: false });
}

export async function publishDrawAction(divisionId: string, canvas: z.input<typeof drawCanvas>) {
  return run(async () => {
    const r = await tournamentsSvc.publishDraw(id.parse(divisionId), drawCanvas.parse(canvas));
    return { fixtures: r.fixtures.length, format: r.format };
  });
}

export async function clearDrawAction(divisionId: string) {
  return run(() => tournamentsSvc.clearDraw(id.parse(divisionId)));
}

/** Put every team of the tournament into one draw (only before any match starts). */
export async function combineDivisionsAction(tournamentId: string) {
  return run(() => tournamentsSvc.combineDivisions(id.parse(tournamentId)));
}

export async function refreshAction() {
  return run(async () => undefined);
}

// ─── Matches ────────────────────────────────────────────────────────────────

export async function createFriendlyMatchAction(input: { teamAId: string; teamBId: string; rules: z.input<typeof rules>; venue?: string | null }) {
  return run(async () => {
    const m = await matchesSvc.createFriendlyMatch({
      teamAId: id.parse(input.teamAId),
      teamBId: id.parse(input.teamBId),
      rules: rules.parse(input.rules),
      venue: input.venue ?? null,
    });
    return m.id;
  });
}

export async function deleteMatchAction(matchId: string) {
  return run(() => matchesSvc.deleteMatch(id.parse(matchId)));
}

export async function startMatchAction(matchId: string, input: { tossWinnerId: string; tossDecision: "bat" | "bowl"; playingXi: Record<string, string[]>; oversLimit?: number | null }) {
  return run(() =>
    matchesSvc.startMatch(id.parse(matchId), {
      tossWinnerId: id.parse(input.tossWinnerId),
      tossDecision: z.enum(["bat", "bowl"]).parse(input.tossDecision),
      playingXi: z.record(z.string(), z.array(id)).parse(input.playingXi),
      oversLimit: z.number().int().min(1).max(50).nullable().optional().parse(input.oversLimit),
    }),
  );
}

const nullableId = id.nullable().optional();

export async function setCreaseAction(matchId: string, patch: { strikerId?: string | null; nonStrikerId?: string | null; bowlerId?: string | null }) {
  return run(() =>
    matchesSvc.setCrease(id.parse(matchId), z.object({ strikerId: nullableId, nonStrikerId: nullableId, bowlerId: nullableId }).parse(patch)),
  );
}

export async function swapStrikeAction(matchId: string) {
  return run(() => matchesSvc.swapStrike(id.parse(matchId)));
}

const run0 = z.number().int().min(0).max(10);
const ballInput = z.object({
  batRuns: run0,
  extras: z.object({ wides: run0, noBalls: run0, byes: run0, legByes: run0, penalty: run0 }),
  wicket: z.object({ kind: z.enum(DISMISSAL_KINDS), playerOutId: id, fielderId: id.nullable().optional() }).nullable().optional(),
});

export async function recordBallAction(matchId: string, input: z.input<typeof ballInput>) {
  return run(() => matchesSvc.recordBall(id.parse(matchId), ballInput.parse(input)));
}

export async function undoLastBallAction(matchId: string) {
  return run(() => matchesSvc.undoLastBall(id.parse(matchId)));
}

export async function startSecondInningsAction(matchId: string) {
  return run(() => matchesSvc.startSecondInnings(id.parse(matchId)));
}

export async function endInningsAction(matchId: string) {
  return run(() => matchesSvc.endInnings(id.parse(matchId)));
}

export async function decideTieAction(matchId: string, winnerTeamId: string, method: string) {
  return run(() => matchesSvc.decideTie(id.parse(matchId), id.parse(winnerTeamId), z.string().max(30).parse(method)));
}

export async function abandonMatchAction(matchId: string) {
  return run(() => matchesSvc.abandonMatch(id.parse(matchId)));
}

// ─── Backup ─────────────────────────────────────────────────────────────────

export async function previewBackupAction(text: string) {
  return run(async () => {
    const b = backup.parseBackup(text);
    return { exportedAt: b.exportedAt, counts: b.counts };
  }, { refresh: false });
}

export async function restoreBackupAction(text: string, mode: "replace" | "merge") {
  return run(async () => backup.restoreBackup(backup.parseBackup(text), z.enum(["replace", "merge"]).parse(mode)));
}

export async function clearAllDataAction() {
  return run(() => backup.clearAllData());
}
