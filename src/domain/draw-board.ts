import {
  H,
  connect,
  connectionError,
  nextGroupName,
  teamNodeId,
  type CanvasEdge,
  type CanvasNode,
  type DrawCanvas,
  type GroupNode,
  type KnockoutStage,
  type MatchNode,
} from "./draw-canvas";

/**
 * Operations behind the draw board: one picture holding every team, the
 * matches they are paired into, and the rounds the winners move on to.
 * Everything here is pure: take a canvas, return a new one.
 *
 * A bye needs no special concept. A team placed straight into a match that is
 * not in the first column simply skips the earlier rounds.
 */

export type SlotName = "a" | "b";
export type SlotSource = { team: string } | { group: string; position: number } | { winner: string } | { loser: string };

export const COLUMN_WIDTH = 320;
export const ROW_GAP = 24;
export const MATCH_HEIGHT = 132;
export const groupHeight = (members: number) => 60 + Math.max(2, members) * 30;

// ─── Reading the canvas ─────────────────────────────────────────────────────

const isSlot = (h: string | null | undefined): h is SlotName => h === H.a || h === H.b;

export function slotEdge(canvas: DrawCanvas, matchId: string, slot: SlotName): CanvasEdge | undefined {
  return canvas.edges.find((e) => e.target === matchId && e.targetHandle === slot);
}

export function sourceOfEdge(canvas: DrawCanvas, e: CanvasEdge): SlotSource | null {
  const s = canvas.nodes.find((n) => n.id === e.source);
  if (!s) return null;
  if (s.type === "team") return { team: s.data.teamId };
  if (s.type === "group") return { group: s.id, position: Number(/^pos-(\d+)$/.exec(e.sourceHandle ?? "")?.[1] ?? 1) };
  return e.sourceHandle === H.loser ? { loser: s.id } : { winner: s.id };
}

/** Teams that already go somewhere (a group or a match slot). */
export function placedTeamIds(canvas: DrawCanvas): Set<string> {
  const placed = new Set<string>();
  const byId = new Map(canvas.nodes.map((n) => [n.id, n]));
  for (const e of canvas.edges) {
    const s = byId.get(e.source);
    if (s?.type === "team") placed.add(s.data.teamId);
  }
  return placed;
}

export function groupMembers(canvas: DrawCanvas, groupId: string): string[] {
  const byId = new Map(canvas.nodes.map((n) => [n.id, n]));
  return canvas.edges
    .filter((e) => e.target === groupId)
    .map((e) => byId.get(e.source))
    .filter((n): n is Extract<CanvasNode, { type: "team" }> => n?.type === "team")
    .sort((a, b) => a.position.y - b.position.y)
    .map((n) => n.data.teamId);
}

// ─── Editing ────────────────────────────────────────────────────────────────

export interface EditResult {
  canvas: DrawCanvas;
  /** Why nothing changed, when it didn't. */
  error?: string;
}

/** Put a team, a group place or a match result into a slot (replacing what was there). */
export function setSlot(canvas: DrawCanvas, matchId: string, slot: SlotName, source: SlotSource): EditResult {
  const c =
    "team" in source
      ? { source: teamNodeId(source.team), sourceHandle: H.out as string }
      : "group" in source
        ? { source: source.group, sourceHandle: H.pos(source.position) as string }
        : "winner" in source
          ? { source: source.winner, sourceHandle: H.winner as string }
          : { source: source.loser, sourceHandle: H.loser as string };
  const conn = { ...c, target: matchId, targetHandle: slot };
  if ("team" in source && alreadyPlaced(canvas, source.team, matchId, slot)) return { canvas, error: ALREADY_PLACED };
  const error = connectionError(canvas, conn);
  if (error) return { canvas, error };
  return { canvas: normalizeBoard(connect(canvas, conn)) };
}

const ALREADY_PLACED = "That team is already in the draw. Take it out of its place first.";

/** On the board a team has one place: a group, or one match slot (later rounds come from results). */
function alreadyPlaced(canvas: DrawCanvas, teamId: string, target: string, handle: string): boolean {
  const tn = teamNodeId(teamId);
  return canvas.edges.some((e) => e.source === tn && !(e.target === target && (e.targetHandle ?? H.in) === handle));
}

export function clearSlot(canvas: DrawCanvas, matchId: string, slot: SlotName): DrawCanvas {
  return normalizeBoard({ ...canvas, edges: canvas.edges.filter((e) => !(e.target === matchId && e.targetHandle === slot)) });
}

/** A new, empty match in a board column (0 = first round). */
export function addMatch(canvas: DrawCanvas, id: string, column = 0): DrawCanvas {
  return normalizeBoard({ ...canvas, nodes: [...canvas.nodes, newMatch(id, column)] });
}

function newMatch(id: string, column: number): MatchNode {
  return { id, type: "match", position: { x: 0, y: Number.MAX_SAFE_INTEGER / 4 }, data: { stage: "round", column } };
}

/** Pair two teams in a new first-round match. */
export function pairTeams(canvas: DrawCanvas, teamA: string, teamB: string, id: string): EditResult {
  if (teamA === teamB) return { canvas, error: "A team can't play itself." };
  let c = addMatch(canvas, id, 0);
  for (const [slot, team] of [["a", teamA], ["b", teamB]] as const) {
    const r = setSlot(c, id, slot, { team });
    if (r.error) return { canvas, error: r.error };
    c = r.canvas;
  }
  return { canvas: c };
}

/**
 * Give a team a bye: it skips round 1 and waits in a second-round match
 * (the first one with an open slot, or a new one).
 */
export function giveBye(canvas: DrawCanvas, teamId: string, newId: () => string): EditResult {
  const placed = layoutBoard(canvas);
  const open = canvas.nodes
    .filter((n): n is MatchNode => n.type === "match" && placed.get(n.id)?.col === 1)
    .sort((a, b) => (placed.get(a.id)?.y ?? 0) - (placed.get(b.id)?.y ?? 0))
    .flatMap((m) => (["a", "b"] as const).filter((s) => !slotEdge(canvas, m.id, s)).map((s) => ({ id: m.id, slot: s })))
    .filter((t) => !connectionError(canvas, { source: teamNodeId(teamId), sourceHandle: H.out, target: t.id, targetHandle: t.slot }));
  if (open[0]) return setSlot(canvas, open[0].id, open[0].slot, { team: teamId });
  const id = newId();
  return setSlot(addMatch(canvas, id, 1), id, "a", { team: teamId });
}

export function addGroup(canvas: DrawCanvas, id: string): DrawCanvas {
  return normalizeBoard({
    ...canvas,
    nodes: [...canvas.nodes, { id, type: "group", position: { x: 0, y: Number.MAX_SAFE_INTEGER / 4 }, data: { name: nextGroupName(canvas) } }],
  });
}

export function renameNode(canvas: DrawCanvas, id: string, text: string): DrawCanvas {
  return {
    ...canvas,
    nodes: canvas.nodes.map((n) =>
      n.id !== id ? n : n.type === "group" ? { ...n, data: { name: text.slice(0, 24) } } : n.type === "match" ? { ...n, data: { ...n.data, label: text.slice(0, 40) || undefined } } : n,
    ),
  };
}

export function removeNode(canvas: DrawCanvas, id: string): DrawCanvas {
  const n = canvas.nodes.find((x) => x.id === id);
  if (!n || n.type === "team") return canvas;
  return normalizeBoard({ ...canvas, nodes: canvas.nodes.filter((x) => x.id !== id), edges: canvas.edges.filter((e) => e.source !== id && e.target !== id) });
}

export function addTeamToGroup(canvas: DrawCanvas, groupId: string, teamId: string): EditResult {
  const conn = { source: teamNodeId(teamId), sourceHandle: H.out as string, target: groupId, targetHandle: H.in as string };
  if (alreadyPlaced(canvas, teamId, groupId, H.in)) return { canvas, error: ALREADY_PLACED };
  const error = connectionError(canvas, conn);
  if (error) return { canvas, error };
  // Keep members in the order they were added.
  const last = Math.max(-1, ...groupMembers(canvas, groupId).map((t) => canvas.nodes.find((n) => n.id === teamNodeId(t))?.position.y ?? 0));
  const next = connect(canvas, conn);
  next.nodes = next.nodes.map((n) => (n.id === teamNodeId(teamId) ? { ...n, position: { ...n.position, y: last + 1 } } : n));
  return { canvas: normalizeBoard(next) };
}

export function removeTeamFromGroup(canvas: DrawCanvas, groupId: string, teamId: string): DrawCanvas {
  return normalizeBoard({ ...canvas, edges: canvas.edges.filter((e) => !(e.target === groupId && e.source === teamNodeId(teamId))) });
}

/**
 * "Next round": the winners of the earliest unfinished round move on. They
 * fill open slots in the next column first (next to teams that had a bye),
 * then pair up in new matches, in board order. An odd one out gets a match
 * with its second slot open.
 */
export function addNextRound(canvas: DrawCanvas, newId: () => string): DrawCanvas {
  const plan = nextRoundPlan(canvas);
  if (!plan) return canvas;
  let next = canvas;
  const winners = [...plan.winners];
  for (const t of plan.targets) {
    const w = winners.shift();
    if (!w) break;
    next = connect(next, { source: w, sourceHandle: H.winner, target: t.id, targetHandle: t.slot });
  }
  while (winners.length) {
    const id = newId();
    next = { ...next, nodes: [...next.nodes, newMatch(id, plan.column)] };
    for (const slot of ["a", "b"] as const) {
      const w = winners.shift();
      if (w) next = connect(next, { source: w, sourceHandle: H.winner, target: id, targetHandle: slot });
    }
  }
  return normalizeBoard(next);
}

export function canAddNextRound(canvas: DrawCanvas): boolean {
  return !!nextRoundPlan(canvas);
}

function nextRoundPlan(canvas: DrawCanvas): { winners: string[]; targets: { id: string; slot: SlotName }[]; column: number } | null {
  const byId = new Map(canvas.nodes.map((n) => [n.id, n]));
  const placed = layoutBoard(canvas);
  const open = openMatches(canvas, byId);
  if (open.length === 0) return null;
  const column = Math.min(...open.map((id) => placed.get(id)?.col ?? 0));
  const winners = open.filter((id) => (placed.get(id)?.col ?? 0) === column);
  const targets = canvas.nodes
    .filter((n): n is MatchNode => n.type === "match" && placed.get(n.id)?.col === column + 1)
    .sort((a, b) => (placed.get(a.id)?.y ?? 0) - (placed.get(b.id)?.y ?? 0))
    .flatMap((m) => (["a", "b"] as const).filter((s) => !slotEdge(canvas, m.id, s)).map((s) => ({ id: m.id, slot: s })));
  // A lone winner with nowhere to go is the champion: the draw is complete.
  if (winners.length === 1 && targets.length === 0 && open.length === 1) return null;
  if (winners.length === 1 && targets.length === 0) {
    // One match left over in this round while later rounds exist: send it on with the next column's open matches.
    return { winners: [...winners, ...open.filter((id) => !winners.includes(id))].slice(0, 2), targets: [], column: column + 1 };
  }
  return { winners, targets, column: column + 1 };
}

/** Matches whose winner doesn't go anywhere yet (third-place play-offs excluded), left to right, top to bottom. */
function openMatches(canvas: DrawCanvas, byId: Map<string, CanvasNode>): string[] {
  const placed = layoutBoard(canvas);
  const done = new Set(canvas.edges.filter((e) => e.sourceHandle === H.winner && byId.get(e.target)?.type === "match").map((e) => e.source));
  const loserFed = (id: string) => [H.a, H.b].every((s) => slotEdge(canvas, id, s)?.sourceHandle === H.loser);
  const at = (id: string) => placed.get(id) ?? { col: 0, y: 0 };
  return canvas.nodes
    .filter((n): n is MatchNode => n.type === "match" && !done.has(n.id) && !loserFed(n.id))
    .sort((a, b) => at(a.id).col - at(b.id).col || at(a.id).y - at(b.id).y)
    .map((n) => n.id);
}

// ─── What can go in a slot ──────────────────────────────────────────────────

export interface SlotChoices {
  teams: string[];
  groups: { id: string; name: string; positions: number[] }[];
  winners: string[];
  losers: string[];
}

/** Everything that could legitimately be dropped into this slot right now. */
export function slotChoices(canvas: DrawCanvas, matchId: string, slot: SlotName): SlotChoices {
  const placed = placedTeamIds(canvas);
  const used = new Set(canvas.edges.map((e) => `${e.source}|${e.sourceHandle}`));
  const ok = (source: string, sourceHandle: string) =>
    !used.has(`${source}|${sourceHandle}`) && !connectionError(canvas, { source, sourceHandle, target: matchId, targetHandle: slot });

  const teams = canvas.nodes
    .filter((n): n is Extract<CanvasNode, { type: "team" }> => n.type === "team" && !placed.has(n.data.teamId))
    .filter((n) => !connectionError(canvas, { source: n.id, sourceHandle: H.out, target: matchId, targetHandle: slot }))
    .map((n) => n.data.teamId);

  const groups = canvas.nodes
    .filter((n): n is GroupNode => n.type === "group")
    .map((g) => {
      const size = groupMembers(canvas, g.id).length;
      const positions = Array.from({ length: size }, (_, i) => i + 1).filter((p) => ok(g.id, H.pos(p)));
      return { id: g.id, name: g.data.name, positions };
    })
    .filter((g) => g.positions.length > 0);

  const matchIds = canvas.nodes.filter((n) => n.type === "match" && n.id !== matchId).map((n) => n.id);
  return {
    teams,
    groups,
    winners: matchIds.filter((id) => ok(id, H.winner)),
    losers: matchIds.filter((id) => ok(id, H.loser)),
  };
}

// ─── Layout and stages ──────────────────────────────────────────────────────

export interface Placed {
  col: number;
  x: number;
  y: number;
  h: number;
}

/**
 * Column per round: a match sits one column right of the matches that feed it
 * (groups are column 0). Rows follow the feeders so the lines stay short.
 * Heights default to the editor's; the live board passes taller group boxes.
 */
export function layoutBoard(canvas: DrawCanvas, heightOf?: (n: CanvasNode) => number): Map<string, Placed> {
  const nodes = canvas.nodes.filter((n) => n.type !== "team");
  const byId = new Map(canvas.nodes.map((n) => [n.id, n]));
  const height = (n: CanvasNode) => heightOf?.(n) ?? (n.type === "group" ? groupHeight(groupMembers(canvas, n.id).length) : MATCH_HEIGHT);
  const feeders = (id: string) =>
    canvas.edges.filter((e) => e.target === id && isSlot(e.targetHandle) && byId.get(e.source)?.type !== "team").map((e) => e.source);

  // Right-align by rounds-to-go (so a semi-final with two byes sits beside the other semi),
  // but never left of a feeder.
  const depth = winnerDepths(canvas);
  const maxDepth = Math.max(0, ...depth.values());
  const col = new Map<string, number>();
  const colOf = (id: string, seen: Set<string>): number => {
    if (col.has(id)) return col.get(id)!;
    const n = byId.get(id);
    if (!n || n.type === "group" || seen.has(id)) return 0;
    seen.add(id);
    const hint = n.type === "match" ? n.data.column : undefined;
    const c = Math.max(hint ?? maxDepth - (depth.get(id) ?? 0), ...feeders(id).map((f) => colOf(f, seen) + 1));
    seen.delete(id);
    col.set(id, c);
    return c;
  };
  for (const n of nodes) colOf(n.id, new Set());

  const order = new Map<string, number>(); // rank within its column
  const rankOf = (id: string) => order.get(id) ?? 0;
  const stored = (n: CanvasNode) => [n.position.y, n.position.x] as const;
  const out = new Map<string, Placed>();
  const maxCol = Math.max(0, ...[...col.values()]);

  for (let c = 0; c <= maxCol; c++) {
    const inCol = nodes.filter((n) => col.get(n.id) === c);
    const key = (n: CanvasNode) => {
      const f = feeders(n.id).filter((x) => order.has(x));
      return f.length ? f.reduce((s, x) => s + rankOf(x), 0) / f.length : Number.POSITIVE_INFINITY;
    };
    inCol.sort((a, b) => {
      const ka = key(a);
      const kb = key(b);
      if (ka !== kb && (Number.isFinite(ka) || Number.isFinite(kb))) return ka - kb;
      const [ay, ax] = stored(a);
      const [by, bx] = stored(b);
      return ay - by || ax - bx || canvas.nodes.indexOf(a) - canvas.nodes.indexOf(b);
    });
    let bottom = 0;
    inCol.forEach((n, i) => {
      order.set(n.id, i);
      const h = height(n);
      const fs = feeders(n.id).map((f) => out.get(f)).filter((p): p is Placed => !!p);
      const want = fs.length ? fs.reduce((s, p) => s + p.y + p.h / 2, 0) / fs.length - h / 2 : bottom;
      const y = Math.max(bottom, want);
      out.set(n.id, { col: c, x: c * COLUMN_WIDTH, y, h });
      bottom = y + h + ROW_GAP;
    });
  }
  return out;
}

/** How many more wins a match's winner needs to lift the trophy (0 = the last match). */
function winnerDepths(canvas: DrawCanvas): Map<string, number> {
  const byId = new Map(canvas.nodes.map((n) => [n.id, n]));
  const next = (id: string) => canvas.edges.filter((e) => e.source === id && e.sourceHandle === H.winner && byId.get(e.target)?.type === "match").map((e) => e.target);
  const depth = new Map<string, number>();
  const depthOf = (id: string, seen: Set<string>): number => {
    if (depth.has(id)) return depth.get(id)!;
    if (seen.has(id)) return 0;
    seen.add(id);
    const d = Math.max(-1, ...next(id).map((t) => depthOf(t, seen))) + 1;
    seen.delete(id);
    depth.set(id, d);
    return d;
  };
  for (const n of canvas.nodes) if (n.type === "match") depthOf(n.id, new Set());
  return depth;
}

/**
 * Final, semi-final, quarter-final by how many wins separate a match from the
 * end. Until the draw has a single last match, every match is a plain round.
 */
export function stageFor(canvas: DrawCanvas): Map<string, KnockoutStage> {
  const depth = winnerDepths(canvas);
  const matches = canvas.nodes.filter((n): n is MatchNode => n.type === "match");
  const fedByLosers = (id: string) => [H.a, H.b].every((s) => slotEdge(canvas, id, s)?.sourceHandle === H.loser);
  const finals = matches.filter((m) => (depth.get(m.id) ?? 0) === 0 && !fedByLosers(m.id));
  const out = new Map<string, KnockoutStage>();
  for (const m of matches) {
    const d = depth.get(m.id) ?? 0;
    const stage: KnockoutStage =
      finals.length !== 1 || (d === 0 && fedByLosers(m.id)) ? "round" : d === 0 ? "final" : d === 1 ? "semifinal" : d === 2 ? "quarterfinal" : "round";
    out.set(m.id, stage);
  }
  return out;
}

/** Re-flow positions and stage names after any edit. Team nodes keep their order. */
export function normalizeBoard(canvas: DrawCanvas): DrawCanvas {
  const stages = stageFor(canvas);
  const placed = layoutBoard(canvas);
  return {
    ...canvas,
    nodes: canvas.nodes.map((n) => {
      if (n.type === "team") return n;
      const p = placed.get(n.id);
      const position = p ? { x: p.x, y: Math.round(p.y) } : n.position;
      if (n.type === "match") return { ...n, position, data: { ...n.data, stage: stages.get(n.id) ?? n.data.stage } };
      return { ...n, position };
    }),
  };
}

/** Does this team skip the first round? (It goes straight into a match that isn't in column 0.) */
export function byeTeamIds(canvas: DrawCanvas): Set<string> {
  const placed = layoutBoard(canvas);
  const out = new Set<string>();
  const byId = new Map(canvas.nodes.map((n) => [n.id, n]));
  for (const e of canvas.edges) {
    const s = byId.get(e.source);
    if (s?.type === "team" && byId.get(e.target)?.type === "match" && (placed.get(e.target)?.col ?? 0) > 0) out.add(s.data.teamId);
  }
  return out;
}
