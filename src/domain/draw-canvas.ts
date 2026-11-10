import { GROUP_NAMES, numberFixtures, roundRobin, type DrawFixture } from "./draw";
import type { MatchStage, TeamSlotSource, TournamentFormat } from "./types";

/**
 * Manual draw: the user builds the draw on a canvas (React Flow on the client)
 * and this module turns that canvas into fixtures. It is pure, so the canvas
 * can validate live in the browser and the server re-checks before saving.
 *
 * Nodes
 * - team:  one per division team. Handle `out` (can feed many places).
 * - group: teams that play each other (round robin). Handle `in`, and one
 *          output per finishing position (`pos-1`, `pos-2`, …).
 * - match: a single fixture. Slots `a` and `b`; outputs `winner` and `loser`.
 *
 * Edges mean "goes into": team → group, team → slot, group position → slot,
 * match winner/loser → slot. Each slot takes exactly one edge, and every
 * output except a team's is used at most once.
 */

export const KO_STAGES = ["round", "quarterfinal", "semifinal", "final"] as const;
export type KnockoutStage = (typeof KO_STAGES)[number];

export const STAGE_LABELS: Record<KnockoutStage, string> = {
  round: "Match",
  quarterfinal: "Quarter-final",
  semifinal: "Semi-final",
  final: "Final",
};

export interface XY {
  x: number;
  y: number;
}

export type TeamNode = { id: string; type: "team"; position: XY; data: { teamId: string } };
export type GroupNode = { id: string; type: "group"; position: XY; data: { name: string } };
export type MatchNode = { id: string; type: "match"; position: XY; data: { label?: string; stage: KnockoutStage; /** Board column the user put it in (layout hint). */ column?: number } };
export type CanvasNode = TeamNode | GroupNode | MatchNode;

export interface CanvasEdge {
  id: string;
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
}

export interface DrawCanvas {
  version: 1;
  /** Groups play each other twice. */
  doubleRoundRobin: boolean;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
}

export const H = {
  out: "out",
  in: "in",
  a: "a",
  b: "b",
  winner: "winner",
  loser: "loser",
  pos: (n: number) => `pos-${n}`,
} as const;

export function positionOf(handle: string | null | undefined): number | null {
  const m = /^pos-(\d+)$/.exec(handle ?? "");
  return m ? Number(m[1]) : null;
}

export const teamNodeId = (teamId: string) => `team:${teamId}`;
export const edgeId = (e: Omit<CanvasEdge, "id">) => `e:${e.source}:${e.sourceHandle ?? ""}->${e.target}:${e.targetHandle ?? ""}`;

// ─── Building and reconciling ───────────────────────────────────────────────

const TEAM_X = 0;
const TEAM_GAP = 76;

/** Make sure every division team has exactly one node; drop anything that no longer belongs. */
export function reconcileCanvas(canvas: DrawCanvas | null | undefined, teamIds: string[]): DrawCanvas {
  const base: DrawCanvas = canvas ? structuredClone(canvas) : { version: 1, doubleRoundRobin: false, nodes: [], edges: [] };
  const wanted = new Set(teamIds);
  const seen = new Set<string>();
  base.nodes = base.nodes.filter((n) => {
    if (n.type !== "team") return true;
    if (!wanted.has(n.data.teamId) || seen.has(n.data.teamId)) return false;
    seen.add(n.data.teamId);
    return true;
  });
  let y = Math.max(-TEAM_GAP, ...base.nodes.filter((n) => n.type === "team").map((n) => n.position.y));
  for (const teamId of teamIds) {
    if (seen.has(teamId)) continue;
    y += TEAM_GAP;
    base.nodes.push({ id: teamNodeId(teamId), type: "team", position: { x: TEAM_X, y }, data: { teamId } });
  }
  const ids = new Set(base.nodes.map((n) => n.id));
  base.edges = base.edges.filter((e) => ids.has(e.source) && ids.has(e.target));
  return base;
}

export function nextGroupName(canvas: DrawCanvas): string {
  const used = new Set(canvas.nodes.filter((n) => n.type === "group").map((n) => n.data.name.trim().toUpperCase()));
  return GROUP_NAMES.find((g) => !used.has(g)) ?? `G${used.size + 1}`;
}

// ─── Connections ────────────────────────────────────────────────────────────

export interface Connection {
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
}

type Kind = "team-group" | "team-slot" | "group-slot" | "match-slot";

function classify(nodes: Map<string, CanvasNode>, c: Connection): { kind: Kind } | { error: string } {
  const s = nodes.get(c.source);
  const t = nodes.get(c.target);
  if (!s || !t) return { error: "That box no longer exists." };
  if (s.id === t.id) return { error: "A box can't connect to itself." };
  const slot = t.type === "match" && (c.targetHandle === H.a || c.targetHandle === H.b);
  if (s.type === "team" && (c.sourceHandle ?? H.out) === H.out) {
    if (t.type === "group" && (c.targetHandle ?? H.in) === H.in) return { kind: "team-group" };
    if (slot) return { kind: "team-slot" };
    return { error: "Connect a team to a group or a match slot." };
  }
  if (s.type === "group" && positionOf(c.sourceHandle) !== null) {
    if (slot) return { kind: "group-slot" };
    return { error: "A group position can only go into a match slot." };
  }
  if (s.type === "match" && (c.sourceHandle === H.winner || c.sourceHandle === H.loser)) {
    if (slot) return { kind: "match-slot" };
    return { error: "A match result can only go into another match slot." };
  }
  return { error: "Those two points can't be connected." };
}

/** Does following winner/loser edges from `from` reach `to`? */
function reaches(edges: CanvasEdge[], nodes: Map<string, CanvasNode>, from: string, to: string): boolean {
  const stack = [from];
  const seen = new Set<string>();
  while (stack.length) {
    const id = stack.pop()!;
    if (id === to) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const e of edges) if (e.source === id && nodes.get(e.source)?.type === "match" && nodes.get(e.target)?.type === "match") stack.push(e.target);
  }
  return false;
}

/** Edges that `c` replaces: the slot's old input, the output's old use, the team's old group. */
function displaced(edges: CanvasEdge[], nodes: Map<string, CanvasNode>, c: Connection, kind: Kind): CanvasEdge[] {
  return edges.filter((e) => {
    if (kind !== "team-group" && e.target === c.target && e.targetHandle === c.targetHandle) return true;
    if (kind === "group-slot" || kind === "match-slot") if (e.source === c.source && e.sourceHandle === c.sourceHandle) return true;
    if (kind === "team-group" && e.source === c.source && nodes.get(e.target)?.type === "group") return true;
    return false;
  });
}

/** Why `c` can't be added (after the edges it replaces are removed), or null when it can. */
export function connectionError(canvas: DrawCanvas, c: Connection): string | null {
  const nodes = new Map(canvas.nodes.map((n) => [n.id, n]));
  const k = classify(nodes, c);
  if ("error" in k) return k.error;
  const gone = new Set(displaced(canvas.edges, nodes, c, k.kind).map((e) => e.id));
  const edges = canvas.edges.filter((e) => !gone.has(e.id));
  if (edges.some((e) => e.source === c.source && e.target === c.target && e.targetHandle === c.targetHandle)) return "Already connected.";
  if (k.kind === "team-slot" || k.kind === "match-slot" || k.kind === "group-slot") {
    const other = edges.find((e) => e.target === c.target && e.targetHandle !== c.targetHandle && (e.targetHandle === H.a || e.targetHandle === H.b));
    if (other && other.source === c.source) {
      return k.kind === "team-slot" ? "A team can't play itself." : "Both slots can't come from the same box.";
    }
  }
  if (k.kind === "match-slot" && reaches(edges, nodes, c.target, c.source)) return "That would make a loop: a match can't feed itself.";
  return null;
}

/** Add `c`, replacing whatever it displaces. Returns the canvas unchanged if the connection isn't allowed. */
export function connect(canvas: DrawCanvas, c: Connection): DrawCanvas {
  if (connectionError(canvas, c)) return canvas;
  const nodes = new Map(canvas.nodes.map((n) => [n.id, n]));
  const k = classify(nodes, c) as { kind: Kind };
  const gone = new Set(displaced(canvas.edges, nodes, c, k.kind).map((e) => e.id));
  const sourceHandle = c.sourceHandle ?? (nodes.get(c.source)?.type === "team" ? H.out : null);
  const targetHandle = c.targetHandle ?? (nodes.get(c.target)?.type === "group" ? H.in : null);
  const edge = { source: c.source, sourceHandle, target: c.target, targetHandle };
  return { ...canvas, edges: [...canvas.edges.filter((e) => !gone.has(e.id)), { id: edgeId(edge), ...edge }] };
}

// ─── Compile ────────────────────────────────────────────────────────────────

export interface DrawIssue {
  level: "error" | "warning";
  message: string;
  nodeId?: string;
}

export interface CompiledDraw {
  issues: DrawIssue[];
  /** Empty when there are errors. */
  fixtures: DrawFixture[];
  groups: { name: string; teamIds: string[] }[];
  format: TournamentFormat;
  groupCount: number;
  qualifiersPerGroup: number;
}

export interface CompileOptions {
  teamIds: string[];
  newId: () => string;
  teamName?: (teamId: string) => string;
}

export function compileDraw(canvas: DrawCanvas, opts: CompileOptions): CompiledDraw {
  const issues: DrawIssue[] = [];
  const err = (message: string, nodeId?: string) => issues.push({ level: "error", message, nodeId });
  const warn = (message: string, nodeId?: string) => issues.push({ level: "warning", message, nodeId });
  const nameOf = (teamId: string) => opts.teamName?.(teamId) ?? "A team";

  const nodes = new Map(canvas.nodes.map((n) => [n.id, n]));
  const teamNodes = canvas.nodes.filter((n): n is TeamNode => n.type === "team");
  const groupNodes = canvas.nodes.filter((n): n is GroupNode => n.type === "group");
  const matchNodes = canvas.nodes.filter((n): n is MatchNode => n.type === "match");
  const allowed = new Set(opts.teamIds);
  const teamOfNode = new Map(teamNodes.map((n) => [n.id, n.data.teamId]));

  const seenTeams = new Set<string>();
  for (const n of teamNodes) {
    if (!allowed.has(n.data.teamId)) err("A team on the canvas isn't in this division.", n.id);
    else if (seenTeams.has(n.data.teamId)) err(`${nameOf(n.data.teamId)} appears twice.`, n.id);
    seenTeams.add(n.data.teamId);
  }

  // Every edge must be a legal kind of connection.
  const kinds = new Map<string, Kind>();
  for (const e of canvas.edges) {
    const k = classify(nodes, e);
    if ("error" in k) err(k.error, e.target);
    else kinds.set(e.id, k.kind);
  }
  const legal = canvas.edges.filter((e) => kinds.has(e.id));

  // Outputs other than a team's feed one place only.
  const outUse = new Map<string, number>();
  for (const e of legal) {
    if (kinds.get(e.id) === "team-group" || kinds.get(e.id) === "team-slot") continue;
    const key = `${e.source}|${e.sourceHandle}`;
    outUse.set(key, (outUse.get(key) ?? 0) + 1);
  }
  for (const [key, count] of outUse) if (count > 1) err("One result is going to two places.", key.split("|")[0]);

  // Groups.
  const byY = (a: string, b: string) => (nodes.get(a)?.position.y ?? 0) - (nodes.get(b)?.position.y ?? 0);
  const groupOfTeam = new Map<string, string>();
  const groups: { node: GroupNode; name: string; teamIds: string[] }[] = [];
  const names = new Set<string>();
  for (const g of groupNodes) {
    const name = g.data.name.trim();
    if (!name) err("A group needs a name.", g.id);
    else if (names.has(name.toLowerCase())) err(`Two groups are called "${name}".`, g.id);
    names.add(name.toLowerCase());
    const members = legal
      .filter((e) => e.target === g.id && kinds.get(e.id) === "team-group")
      .map((e) => e.source)
      .sort(byY)
      .map((id) => teamOfNode.get(id)!);
    for (const t of members) {
      if (groupOfTeam.has(t)) err(`${nameOf(t)} is in two groups.`, g.id);
      groupOfTeam.set(t, g.id);
    }
    if (members.length < 2) err(`Group ${name || "?"} needs at least 2 teams.`, g.id);
    groups.push({ node: g, name, teamIds: members });
  }
  const groupById = new Map(groups.map((g) => [g.node.id, g]));
  let qualifiersPerGroup = 0;
  for (const e of legal) {
    if (kinds.get(e.id) !== "group-slot") continue;
    const pos = positionOf(e.sourceHandle)!;
    const g = groupById.get(e.source)!;
    if (pos > g.teamIds.length) err(`Group ${g.name} has no ${ordinalShort(pos)} place.`, g.node.id);
    qualifiersPerGroup = Math.max(qualifiersPerGroup, pos);
  }

  // Matches: both slots filled, from different places, no loops.
  const slotInput = (matchId: string, slot: "a" | "b") => legal.filter((e) => e.target === matchId && e.targetHandle === slot);
  for (const m of matchNodes) {
    const a = slotInput(m.id, "a");
    const b = slotInput(m.id, "b");
    const title = matchTitle(m);
    if (a.length === 0 || b.length === 0) err(`${title} has an empty slot.`, m.id);
    if (a.length > 1 || b.length > 1) err(`${title} has two teams in one slot.`, m.id);
    if (a[0] && b[0] && a[0].source === b[0].source) err(`${title}: both slots come from the same box.`, m.id);
  }
  const loopAt = findLoop(matchNodes, legal, kinds);
  if (loopAt) err("Matches form a loop: a match can't feed itself.", loopAt);

  // Coverage.
  for (const n of teamNodes) {
    if (!legal.some((e) => e.source === n.id)) warn(`${nameOf(n.data.teamId)} isn't in the draw yet.`, n.id);
    const direct = legal.filter((e) => e.source === n.id && kinds.get(e.id) === "team-slot").length;
    if (direct > 1) warn(`${nameOf(n.data.teamId)} is placed straight into ${direct} matches.`, n.id);
  }
  if (groupNodes.length === 0 && matchNodes.length === 0) err("Add a group or a match to start the draw.");

  const format: TournamentFormat = groupNodes.length === 0 ? "knockout" : groupNodes.length === 1 && matchNodes.length === 0 ? "league" : "groups";
  const sortedGroups = [...groups].sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true }));
  const result = { issues, groupCount: groups.length, qualifiersPerGroup, format };
  if (issues.some((i) => i.level === "error")) return { ...result, fixtures: [], groups: sortedGroups.map(({ name, teamIds }) => ({ name, teamIds })) };

  // Group fixtures.
  const fixtures: DrawFixture[] = [];
  for (const g of sortedGroups) {
    const rr = roundRobin(g.teamIds, {
      double: canvas.doubleRoundRobin,
      stage: format === "league" ? "league" : "group",
      groupName: format === "league" ? undefined : g.name,
      newId: opts.newId,
    });
    fixtures.push(...rr.fixtures);
  }

  const labels = matchLabels(canvas);

  const source = (e: CanvasEdge | undefined): { teamId: string | null; src?: TeamSlotSource } => {
    if (!e) return { teamId: null };
    const kind = kinds.get(e.id);
    if (kind === "team-slot") return { teamId: teamOfNode.get(e.source)! };
    if (kind === "group-slot") return { teamId: null, src: { kind: "group", group: groupById.get(e.source)!.name, position: positionOf(e.sourceHandle)! } };
    return { teamId: null, src: { kind: "match", matchId: e.source, outcome: e.sourceHandle === H.loser ? "loser" : "winner" } };
  };

  for (const m of matchNodes) {
    const { label, round } = labels.get(m.id)!;
    const a = source(slotInput(m.id, "a")[0]);
    const b = source(slotInput(m.id, "b")[0]);
    fixtures.push({
      id: m.id,
      round,
      matchNo: 0,
      stage: m.data.stage as MatchStage,
      label,
      teamAId: a.teamId,
      teamBId: b.teamId,
      teamASource: a.src,
      teamBSource: b.src,
    });
  }

  return { ...result, fixtures: numberFixtures(fixtures), groups: sortedGroups.map(({ name, teamIds }) => ({ name, teamIds })) };
}

/**
 * Label and round for every match box. Works on half-built canvases too
 * (ignores bad links, survives loops) so the editor can always show names.
 * A match's round comes after the group rounds, one deeper than its deepest feeder.
 */
export function matchLabels(canvas: DrawCanvas): Map<string, { label: string; round: number }> {
  const nodes = new Map(canvas.nodes.map((n) => [n.id, n]));
  const matchNodes = canvas.nodes.filter((n): n is MatchNode => n.type === "match");
  const legs = canvas.doubleRoundRobin ? 2 : 1;
  let groupRounds = 0;
  for (const g of canvas.nodes) {
    if (g.type !== "group") continue;
    const size = canvas.edges.filter((e) => e.target === g.id && nodes.get(e.source)?.type === "team").length;
    if (size >= 2) groupRounds = Math.max(groupRounds, (size + (size % 2) - 1) * legs);
  }
  const feeders = (id: string) =>
    canvas.edges.filter((e) => e.target === id && nodes.get(e.source)?.type === "match" && (e.targetHandle === H.a || e.targetHandle === H.b)).map((e) => e.source);
  const depth = new Map<string, number>();
  const depthOf = (id: string, visiting: Set<string>): number => {
    if (depth.has(id)) return depth.get(id)!;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const d = 1 + Math.max(0, ...feeders(id).map((f) => depthOf(f, visiting)));
    visiting.delete(id);
    depth.set(id, d);
    return d;
  };
  // Number boxes the way they read on the board: left to right, then top to bottom.
  const ordered = [...matchNodes].sort(
    (x, y) => x.position.x - y.position.x || x.position.y - y.position.y || depthOf(x.id, new Set()) - depthOf(y.id, new Set()),
  );
  const stageCount = new Map<KnockoutStage, number>();
  for (const m of ordered) stageCount.set(m.data.stage, (stageCount.get(m.data.stage) ?? 0) + 1);
  const seen = new Map<string, number>();
  const out = new Map<string, { label: string; round: number }>();
  for (const m of ordered) {
    const round = groupRounds + depthOf(m.id, new Set());
    const key = m.data.stage === "round" ? `round-${round}` : m.data.stage;
    const k = (seen.get(key) ?? 0) + 1;
    seen.set(key, k);
    const auto =
      m.data.stage === "round"
        ? `Round ${round} · Match ${k}`
        : (stageCount.get(m.data.stage) ?? 0) > 1
          ? `${STAGE_LABELS[m.data.stage]} ${k}`
          : STAGE_LABELS[m.data.stage];
    out.set(m.id, { label: m.data.label?.trim() || auto, round });
  }
  return out;
}

export function matchTitle(m: MatchNode): string {
  return m.data.label?.trim() || STAGE_LABELS[m.data.stage];
}

function findLoop(matchNodes: MatchNode[], edges: CanvasEdge[], kinds: Map<string, Kind>): string | null {
  const state = new Map<string, 1 | 2>();
  const next = (id: string) => edges.filter((e) => e.source === id && kinds.get(e.id) === "match-slot").map((e) => e.target);
  const visit = (id: string): string | null => {
    if (state.get(id) === 2) return null;
    if (state.get(id) === 1) return id;
    state.set(id, 1);
    for (const n of next(id)) {
      const hit = visit(n);
      if (hit) return hit;
    }
    state.set(id, 2);
    return null;
  };
  for (const m of matchNodes) {
    const hit = visit(m.id);
    if (hit) return hit;
  }
  return null;
}

function ordinalShort(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
