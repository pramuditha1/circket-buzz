"use client";

import {
  ArrowRight,
  Check,
  CircleAlert,
  CircleCheck,
  CloudCheck,
  Grid2x2,
  LoaderCircle,
  Maximize2,
  Minimize2,
  Plus,
  Radio,
  Rocket,
  RotateCcw,
  SkipForward,
  Swords,
  Trash2,
  TriangleAlert,
  Trophy,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, type DragEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { Modal, Confirm } from "@/components/ui/modal";
import { ToggleRow } from "@/components/ui/stepper";
import { ordinal } from "@/domain/draw";
import {
  COLUMN_WIDTH,
  addGroup,
  addMatch,
  addNextRound,
  addTeamToGroup,
  byeTeamIds,
  canAddNextRound,
  clearSlot,
  giveBye,
  groupMembers,
  layoutBoard,
  normalizeBoard,
  pairTeams,
  placedTeamIds,
  removeNode,
  removeTeamFromGroup,
  renameNode,
  setSlot,
  slotChoices,
  slotEdge,
  sourceOfEdge,
  type EditResult,
  type Placed,
  type SlotName,
  type SlotSource,
} from "@/domain/draw-board";
import { compileDraw, matchLabels, reconcileCanvas, teamNodeId, type CanvasNode, type DrawCanvas, type DrawIssue } from "@/domain/draw-canvas";
import type { TableRow } from "@/domain/stats";
import { settle } from "@/lib/act";
import { cn, plural } from "@/lib/utils";
import { clearDrawAction, publishDrawAction, saveDrawDraftAction } from "@/server/actions";
import type { MatchListItem } from "@/server/services/matches";

export interface BoardTeam {
  id: string;
  name: string;
  shortName: string;
  colour: string;
  icon: string;
}

/** draft: building (autosaves). edit: changing a published draw. live: the published draw with results. */
export type BoardMode = "draft" | "edit" | "live";

export interface DrawBoardProps {
  divisionId: string;
  teams: BoardTeam[];
  canvas: DrawCanvas | null;
  mode: BoardMode;
  onDone?: () => void;
  /** Live mode: the division's matches (same ids as the match boxes), slot captions and group tables. */
  matches?: MatchListItem[];
  slotLabels?: Record<string, { a: string; b: string }>;
  tables?: { groupName: string; rows: TableRow[]; complete: boolean }[];
}

// Box geometry. The connector lines are drawn from these numbers, so boxes use fixed heights.
const NODE_W = 256;
const HEADER = 52;
const BOX_HEAD = 36;
const MATCH_H = 132;
const SLOT_Y = { a: 64, b: 110 } as const;
const ROW = 30;
const PAD = 12;

const groupRows = (members: number, editing: boolean) => Math.max(2, editing ? members + 1 : members);
const groupBoxHeight = (members: number, editing: boolean, fixtures: number) =>
  BOX_HEAD + PAD + groupRows(members, editing) * ROW + PAD + (fixtures ? 28 + fixtures * 28 : 0);
const groupPlaceY = (position: number) => BOX_HEAD + PAD + (position - 1) * ROW + ROW / 2;

type Picker = { kind: "slot"; matchId: string; slot: SlotName } | { kind: "group"; groupId: string } | null;

export function DrawBoard({ divisionId, teams, canvas: saved, mode, onDone, matches = [], slotLabels = {}, tables = [] }: DrawBoardProps) {
  const editing = mode !== "live";
  const teamIds = useMemo(() => teams.map((t) => t.id), [teams]);
  const teamMap = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);
  const initial = useMemo(() => normalizeBoard(reconcileCanvas(saved, teamIds)), [saved, teamIds]);

  const [canvas, setCanvas] = useState<DrawCanvas>(initial);
  const [savedSnapshot, setSavedSnapshot] = useState(() => JSON.stringify(initial));
  const [armed, setArmed] = useState<string | null>(null);
  const [picker, setPicker] = useState<Picker>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [full, setFull] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<null | "reset" | "cancel" | "unpublish">(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");

  const snapshot = JSON.stringify(canvas);
  const dirty = snapshot !== savedSnapshot;

  // Autosave drafts a moment after the last change.
  useEffect(() => {
    if (mode !== "draft" || !dirty) return;
    const handle = setTimeout(async () => {
      setSaveState("saving");
      const r = await settle(saveDrawDraftAction(divisionId, JSON.parse(snapshot)));
      if (r.ok) {
        setSavedSnapshot(snapshot);
        setSaveState("saved");
      } else setSaveState("idle");
    }, 700);
    return () => clearTimeout(handle);
  }, [mode, dirty, snapshot, divisionId]);

  // Warn before leaving with unpublished edits to a published draw.
  useEffect(() => {
    if (mode !== "edit" || !dirty) return;
    const stop = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stop);
    return () => window.removeEventListener("beforeunload", stop);
  }, [mode, dirty]);

  // Clear a highlight after a moment.
  useEffect(() => {
    if (!focus) return;
    const t = setTimeout(() => setFocus(null), 2200);
    return () => clearTimeout(t);
  }, [focus]);

  const compiled = useMemo(
    () => compileDraw(canvas, { teamIds, newId: () => "preview", teamName: (id) => teamMap.get(id)?.name ?? "A team" }),
    [canvas, teamIds, teamMap],
  );
  const errors = compiled.issues.filter((i) => i.level === "error");
  const warnings = compiled.issues.filter((i) => i.level === "warning");
  const issuesByNode = useMemo(() => {
    const m = new Map<string, DrawIssue[]>();
    for (const i of compiled.issues) if (i.nodeId) m.set(i.nodeId, [...(m.get(i.nodeId) ?? []), i]);
    return m;
  }, [compiled.issues]);

  const labels = useMemo(() => new Map([...matchLabels(canvas)].map(([id, v]) => [id, v.label])), [canvas]);
  const matchById = useMemo(() => new Map(matches.map((m) => [m.id, m])), [matches]);
  const tableByGroup = useMemo(() => new Map(tables.map((t) => [t.groupName, t])), [tables]);
  const groupFixtures = (g: Extract<CanvasNode, { type: "group" }>) =>
    editing ? [] : matches.filter((m) => (m.stage === "group" && m.groupName === g.data.name) || (m.stage === "league" && compiled.format === "league"));

  const heightOf = (n: CanvasNode) =>
    n.type === "group" ? groupBoxHeight(groupMembers(canvas, n.id).length, editing, groupFixtures(n).length) : MATCH_H;
  const placed = layoutBoard(canvas, heightOf);
  const boxes = canvas.nodes.filter((n) => n.type !== "team");
  const maxCol = Math.max(0, ...[...placed.values()].map((p) => p.col));
  const columns = boxes.length ? maxCol + 1 : 1;
  const nextRound = editing && canAddNextRound(canvas);
  const width = (columns + (editing ? 1 : 0)) * COLUMN_WIDTH - (COLUMN_WIDTH - NODE_W) + 8;
  const height = HEADER + Math.max(MATCH_H, ...[...placed.values()].map((p) => p.y + p.h)) + 16;
  const placedTeams = placedTeamIds(canvas);
  const byes = byeTeamIds(canvas);

  // ─── Edits ──────────────────────────────────────────────────────────────

  const apply = (r: EditResult | DrawCanvas) => {
    if ("canvas" in r) {
      if (r.error) {
        toast.error(r.error);
        return false;
      }
      setCanvas(r.canvas);
      return true;
    }
    setCanvas(r);
    return true;
  };
  const show = (id: string) => {
    setFocus(id);
    requestAnimationFrame(() => document.getElementById(`box-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" }));
  };

  const tapTeam = (teamId: string) => {
    if (placedTeams.has(teamId)) {
      const e = canvas.edges.find((x) => x.source === teamNodeId(teamId));
      if (e) show(e.target);
      return;
    }
    if (!armed) return setArmed(teamId);
    if (armed === teamId) return setArmed(null);
    const id = crypto.randomUUID();
    if (apply(pairTeams(canvas, armed, teamId, id))) {
      setArmed(null);
      show(id);
    }
  };

  const fillSlot = (matchId: string, slot: SlotName, source: SlotSource) => {
    if (apply(setSlot(canvas, matchId, slot, source))) {
      setArmed(null);
      setPicker(null);
    }
  };

  const tapSlot = (matchId: string, slot: SlotName) => {
    if (armed) fillSlot(matchId, slot, { team: armed });
    else setPicker({ kind: "slot", matchId, slot });
  };

  const dropOn = (e: DragEvent, fn: (teamId: string) => void) => {
    const teamId = e.dataTransfer.getData("application/x-crease-team");
    if (!teamId) return;
    e.preventDefault();
    fn(teamId);
  };

  async function publish() {
    setBusy(true);
    const r = await settle(publishDrawAction(divisionId, canvas), { success: (d) => `Draw published: ${plural(d.fixtures, "match", "matches")}` });
    setBusy(false);
    if (r.ok) {
      setSavedSnapshot(snapshot);
      onDone?.();
    }
  }

  const summary = useMemo(() => {
    if (errors.length) return null;
    const group = compiled.fixtures.filter((f) => f.stage === "group" || f.stage === "league").length;
    const ko = compiled.fixtures.length - group;
    return [group && plural(group, "group match", "group matches"), ko && plural(ko, "knockout match", "knockout matches")].filter(Boolean).join(" + ");
  }, [compiled, errors.length]);

  // ─── Render ─────────────────────────────────────────────────────────────

  const armedTeam = armed ? teamMap.get(armed) : null;
  const unplaced = teams.filter((t) => !placedTeams.has(t.id));
  const zoomControls = (
    <div className="ml-auto flex shrink-0 gap-1 rounded-xl border border-border bg-surface p-1">
      <Button variant="ghost" size="icon-sm" aria-label="Zoom out" disabled={zoom <= 0.5} onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.15).toFixed(2)))}>
        <ZoomOut className="size-4" />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label="Zoom in" disabled={zoom >= 1.15} onClick={() => setZoom((z) => Math.min(1.15, +(z + 0.15).toFixed(2)))}>
        <ZoomIn className="size-4" />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label={full ? "Exit full screen" : "Full screen"} onClick={() => setFull((f) => !f)}>
        {full ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
      </Button>
    </div>
  );

  return (
    <div className={cn("flex flex-col gap-3", full && "fixed inset-0 z-50 overflow-y-auto bg-background p-3 sm:p-4")}>
      {editing && (
        <TeamPool
          teams={teams}
          placed={placedTeams}
          byes={byes}
          armed={armed}
          issues={issuesByNode}
          where={(teamId) => whereIs(canvas, teamId, labels)}
          onTap={tapTeam}
        />
      )}

      {editing && (
        <div className="flex min-h-11 flex-wrap items-center gap-2" aria-live="polite">
          {armedTeam ? (
            <div className="flex flex-1 flex-wrap items-center gap-2 rounded-2xl bg-primary-soft px-3 py-2 text-sm text-primary-soft-foreground">
              <TeamBadge colour={armedTeam.colour} icon={armedTeam.icon} size="xs" />
              <span className="min-w-0 flex-1">
                <strong>{armedTeam.name}</strong>: tap another team to pair them, or tap a slot.
              </span>
              <Button size="sm" variant="outline" onClick={() => apply(giveBye(canvas, armedTeam.id, () => crypto.randomUUID())) && setArmed(null)}>
                <SkipForward className="size-4" /> Give a bye
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setArmed(null)}>
                Cancel
              </Button>
            </div>
          ) : (
            <p className="flex-1 text-sm text-muted-foreground">
              {unplaced.length >= 2
                ? "Tap two teams to pair them in a match. Tap one team and then Give a bye to send it straight to round 2."
                : unplaced.length === 1
                  ? "One team left: tap it to put it in a slot or give it a bye."
                  : nextRound
                    ? "Every team is placed. Tap Next round to send the winners on."
                    : "Every team is placed."}
            </p>
          )}
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            {mode === "draft" &&
              (saveState === "saving" ? (
                <>
                  <LoaderCircle className="size-4 animate-spin" /> Saving…
                </>
              ) : !dirty && saveState === "saved" ? (
                <>
                  <CloudCheck className="size-4" /> Saved
                </>
              ) : null)}
            {mode === "edit" && dirty && "Unpublished changes"}
          </span>
          {zoomControls}
        </div>
      )}
      {!editing && (
        <div className="flex items-center gap-2">
          <p className="text-sm text-muted-foreground">Tap a match to score it or see the scorecard. Winners move on by themselves.</p>
          {zoomControls}
        </div>
      )}

      <div className="relative rounded-3xl border border-border bg-surface-muted/40">
        <div className={cn("overflow-auto p-4", full ? "max-h-[calc(100dvh-14rem)]" : "max-h-[75vh]")} aria-label="Draw board">
          <div style={{ width: width * zoom, height: height * zoom }}>
            <div className="relative origin-top-left" style={{ width, height, transform: `scale(${zoom})` }}>
              {/* Column headings */}
              {Array.from({ length: columns }, (_, c) => (
                <div key={c} className="absolute top-0 flex h-10 items-center gap-2" style={{ left: c * COLUMN_WIDTH, width: NODE_W }}>
                  <h4 className="flex-1 truncate text-sm font-bold tracking-wide text-muted-foreground uppercase">{columnTitle(canvas, placed, c)}</h4>
                  {editing && (
                    <>
                      {c === 0 && (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          onClick={() => apply(addGroup(canvas, crypto.randomUUID()))}
                          title="Add a group (every team in it plays every other)"
                          aria-label="Add a group"
                        >
                          <Grid2x2 className="size-4" />
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="soft"
                        onClick={() => {
                          const id = crypto.randomUUID();
                          apply(addMatch(canvas, id, c));
                          show(id);
                        }}
                      >
                        <Plus className="size-4" /> Match
                      </Button>
                    </>
                  )}
                </div>
              ))}
              {editing && (
                <div className="absolute top-0 flex flex-col gap-2" style={{ left: columns * COLUMN_WIDTH, width: NODE_W }}>
                  <Button
                    size="sm"
                    variant={nextRound ? "primary" : "outline"}
                    disabled={!nextRound}
                    onClick={() => apply(addNextRound(canvas, () => crypto.randomUUID()))}
                    title="Send the winners of the last round on to new matches"
                  >
                    <ArrowRight className="size-4" /> Next round
                  </Button>
                  <p className="px-1 text-xs text-muted-foreground">
                    {nextRound ? "Winners move on: they fill open slots first, then pair up." : boxes.length ? "Pair more teams, or the draw ends here." : ""}
                  </p>
                </div>
              )}

              {/* Lines */}
              <svg className="pointer-events-none absolute inset-0" width={width} height={height} aria-hidden>
                {canvas.edges.map((e) => {
                  const src = canvas.nodes.find((n) => n.id === e.source);
                  if (!src || src.type === "team" || (e.targetHandle !== "a" && e.targetHandle !== "b")) return null;
                  const s = placed.get(src.id);
                  const t = placed.get(e.target);
                  if (!s || !t) return null;
                  const x1 = s.x + NODE_W;
                  const y1 = HEADER + s.y + (src.type === "group" ? groupPlaceY(Number(e.sourceHandle?.slice(4)) || 1) : MATCH_H / 2);
                  const x2 = t.x;
                  const y2 = HEADER + t.y + SLOT_Y[e.targetHandle];
                  const mx = x2 - 24;
                  const loser = e.sourceHandle === "loser";
                  const decided = !editing && matchById.get(src.id)?.status === "completed";
                  return (
                    <path
                      key={e.id}
                      d={`M ${x1} ${y1} H ${mx} V ${y2} H ${x2}`}
                      fill="none"
                      stroke={loser ? "var(--muted-foreground)" : src.type === "group" ? "var(--warning)" : "var(--primary)"}
                      strokeWidth={decided ? 3 : 2}
                      strokeDasharray={loser ? "6 5" : undefined}
                      strokeLinejoin="round"
                      opacity={decided || editing ? 1 : 0.55}
                    />
                  );
                })}
              </svg>

              {/* Boxes */}
              {boxes.map((n) => {
                const p = placed.get(n.id);
                if (!p) return null;
                const style = { left: p.x, top: HEADER + p.y, width: NODE_W };
                const ring = ringOf(issuesByNode.get(n.id), focus === n.id);
                if (n.type === "group") {
                  return (
                    <GroupBox
                      key={n.id}
                      id={n.id}
                      name={n.data.name}
                      style={{ ...style, height: p.h }}
                      ring={ring}
                      editing={editing}
                      members={groupMembers(canvas, n.id)}
                      teams={teamMap}
                      table={tableByGroup.get(compiled.format === "league" ? "" : n.data.name)}
                      fixtures={groupFixtures(n)}
                      error={issuesByNode.get(n.id)?.find((i) => i.level === "error")?.message}
                      onRename={(v) => setCanvas(renameNode(canvas, n.id, v))}
                      onRemove={() => apply(removeNode(canvas, n.id))}
                      onAdd={() => (armed ? apply(addTeamToGroup(canvas, n.id, armed)) && setArmed(null) : setPicker({ kind: "group", groupId: n.id }))}
                      onDropTeam={(e) => dropOn(e, (t) => apply(addTeamToGroup(canvas, n.id, t)))}
                      onRemoveTeam={(t) => apply(removeTeamFromGroup(canvas, n.id, t))}
                    />
                  );
                }
                if (n.type !== "match") return null;
                return (
                  <MatchBox
                    key={n.id}
                    id={n.id}
                    style={style}
                    ring={ring}
                    label={labels.get(n.id) ?? "Match"}
                    final={n.data.stage === "final"}
                    editing={editing}
                    canvas={canvas}
                    col={p.col}
                    labels={labels}
                    teams={teamMap}
                    armed={!!armed}
                    live={matchById.get(n.id)}
                    liveLabels={slotLabels[n.id]}
                    onTapSlot={(slot) => tapSlot(n.id, slot)}
                    onClearSlot={(slot) => apply(clearSlot(canvas, n.id, slot))}
                    onDropSlot={(slot, e) => dropOn(e, (t) => fillSlot(n.id, slot, { team: t }))}
                    onRemove={() => apply(removeNode(canvas, n.id))}
                  />
                );
              })}

              {boxes.length === 0 && (
                <div className="absolute grid place-items-center rounded-2xl border-2 border-dashed border-border p-6 text-center text-sm text-muted-foreground" style={{ left: 0, top: HEADER, width: NODE_W, height: MATCH_H * 2 }}>
                  <span>
                    <Swords className="mx-auto mb-2 size-7" />
                    {editing ? "Tap two teams above to make the first match." : "No matches yet."}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {editing && (
        <div className="space-y-3">
          {canvas.nodes.some((n) => n.type === "group") && (
            <ToggleRow label="Teams in a group play each other twice" checked={canvas.doubleRoundRobin} onChange={(v) => setCanvas({ ...canvas, doubleRoundRobin: v })} />
          )}
          <IssueList errors={errors} warnings={warnings} summary={summary} onShow={(id) => id && show(id)} />
          <div className="flex flex-wrap items-center gap-2">
            <Button size="lg" onClick={publish} disabled={busy || errors.length > 0}>
              {busy ? <LoaderCircle className="size-5 animate-spin" /> : <Rocket className="size-5" />}
              {mode === "edit" ? "Publish changes" : "Publish draw"}
            </Button>
            {mode === "edit" ? (
              <>
                <Button size="lg" variant="outline" onClick={() => (dirty ? setConfirm("cancel") : onDone?.())}>
                  <Undo2 className="size-5" /> Cancel
                </Button>
                <Button variant="ghost" className="ml-auto" onClick={() => setConfirm("unpublish")}>
                  <RotateCcw className="size-4" /> Unpublish draw
                </Button>
              </>
            ) : (
              boxes.length > 0 && (
                <Button variant="ghost" className="ml-auto" onClick={() => setConfirm("reset")}>
                  <RotateCcw className="size-4" /> Start over
                </Button>
              )
            )}
          </div>
        </div>
      )}

      <SlotPicker
        picker={picker}
        canvas={canvas}
        teams={teamMap}
        labels={labels}
        onClose={() => setPicker(null)}
        onPick={(source) => {
          if (picker?.kind === "slot") fillSlot(picker.matchId, picker.slot, source);
          else if (picker?.kind === "group" && "team" in source && apply(addTeamToGroup(canvas, picker.groupId, source.team))) setPicker(null);
        }}
        onClear={() => {
          if (picker?.kind === "slot") apply(clearSlot(canvas, picker.matchId, picker.slot));
          setPicker(null);
        }}
      />

      <Confirm
        open={confirm === "reset"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Start the draw again?"
        description="All matches and groups are removed. Your teams stay."
        confirmLabel="Start over"
        icon={<RotateCcw className="size-6" />}
        onConfirm={() => {
          setCanvas(normalizeBoard(reconcileCanvas(null, teamIds)));
          setArmed(null);
          setConfirm(null);
        }}
      />
      <Confirm
        open={confirm === "cancel"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Discard your changes?"
        description="The published draw stays as it was."
        confirmLabel="Discard changes"
        icon={<Undo2 className="size-6" />}
        onConfirm={() => {
          setConfirm(null);
          onDone?.();
        }}
      />
      <Confirm
        open={confirm === "unpublish"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Unpublish this draw?"
        description="Its matches are removed (none has started, so no scores are lost). The board is kept as a draft."
        confirmLabel="Unpublish"
        icon={<RotateCcw className="size-6" />}
        onConfirm={async () => {
          if ((await settle(clearDrawAction(divisionId), { success: "Draw unpublished" })).ok) {
            setConfirm(null);
            onDone?.();
          }
        }}
      />
    </div>
  );
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function ringOf(issues: DrawIssue[] | undefined, focused: boolean) {
  if (focused) return "border-primary ring-4 ring-primary/30";
  if (issues?.some((i) => i.level === "error")) return "border-accent";
  if (issues?.length) return "border-warning";
  return "border-border";
}

function columnTitle(canvas: DrawCanvas, placed: Map<string, Placed>, col: number): string {
  const inCol = canvas.nodes.filter((n) => n.type !== "team" && placed.get(n.id)?.col === col);
  if (inCol.length === 0) return col === 0 ? "Round 1" : `Round ${col + 1}`;
  if (inCol.every((n) => n.type === "group")) return "Groups";
  const stages = new Set(inCol.filter((n) => n.type === "match").map((n) => (n.type === "match" ? n.data.stage : "round")));
  if (stages.has("final")) return "Final";
  if (stages.size === 1 && stages.has("semifinal")) return "Semi-finals";
  if (stages.size === 1 && stages.has("quarterfinal")) return "Quarter-finals";
  return `Round ${col + 1}`;
}

/** Where a team is placed, for the pool chip. */
function whereIs(canvas: DrawCanvas, teamId: string, labels: Map<string, string>): string | null {
  const e = canvas.edges.find((x) => x.source === teamNodeId(teamId));
  if (!e) return null;
  const t = canvas.nodes.find((n) => n.id === e.target);
  if (t?.type === "group") return `Group ${t.data.name}`;
  return labels.get(e.target) ?? "Match";
}

function sourceText(canvas: DrawCanvas, source: SlotSource, labels: Map<string, string>): string {
  if ("winner" in source) return `Winner of ${labels.get(source.winner) ?? "match"}`;
  if ("loser" in source) return `Loser of ${labels.get(source.loser) ?? "match"}`;
  if ("group" in source) {
    const g = canvas.nodes.find((n) => n.id === source.group);
    return `${ordinal(source.position)} in Group ${g?.type === "group" ? g.data.name : "?"}`;
  }
  return "";
}

// ─── Team pool ──────────────────────────────────────────────────────────────

function TeamPool({
  teams,
  placed,
  byes,
  armed,
  issues,
  where,
  onTap,
}: {
  teams: BoardTeam[];
  placed: Set<string>;
  byes: Set<string>;
  armed: string | null;
  issues: Map<string, DrawIssue[]>;
  where: (teamId: string) => string | null;
  onTap: (teamId: string) => void;
}) {
  const sorted = [...teams].sort((a, b) => Number(placed.has(a.id)) - Number(placed.has(b.id)));
  return (
    <section aria-label="Teams" className="rounded-3xl border border-border bg-surface p-3">
      <div className="mb-2 flex items-center justify-between px-1">
        <h4 className="text-sm font-bold">Teams</h4>
        <span className="text-xs font-medium text-muted-foreground">
          {placed.size} of {teams.length} in the draw
        </span>
      </div>
      <ul className="flex flex-wrap gap-2">
        {sorted.map((t) => {
          const isPlaced = placed.has(t.id);
          const on = armed === t.id;
          const place = where(t.id);
          const warn = issues.get(teamNodeId(t.id))?.length;
          return (
            <li key={t.id}>
              <button
                type="button"
                draggable={!isPlaced}
                onDragStart={(e) => {
                  e.dataTransfer.setData("application/x-crease-team", t.id);
                  e.dataTransfer.effectAllowed = "move";
                }}
                onClick={() => onTap(t.id)}
                aria-pressed={on}
                title={isPlaced ? `${t.name}: ${place}. Tap to show it on the board.` : `Tap to pick ${t.name}`}
                className={cn(
                  "flex h-12 max-w-[15rem] items-center gap-2 rounded-2xl border-2 py-1 pr-3 pl-1.5 text-left transition",
                  on
                    ? "border-primary bg-primary text-primary-foreground shadow-card"
                    : isPlaced
                      ? "border-transparent bg-surface-muted text-muted-foreground"
                      : cn("cursor-grab bg-surface hover:border-primary/50 active:cursor-grabbing", warn ? "border-warning" : "border-border"),
                )}
              >
                <TeamBadge colour={t.colour} icon={t.icon} size="xs" className={cn(isPlaced && "opacity-70")} />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{t.name}</span>
                  {isPlaced && (
                    <span className="flex items-center gap-1 truncate text-[11px]">
                      {byes.has(t.id) ? <SkipForward className="size-3" /> : <Check className="size-3" />}
                      {byes.has(t.id) ? `Bye · ${place}` : place}
                    </span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ─── Boxes ──────────────────────────────────────────────────────────────────

function BoxShell({
  id,
  style,
  ring,
  tone,
  icon,
  title,
  aside,
  children,
  href,
}: {
  id: string;
  style: React.CSSProperties;
  ring: string;
  tone: "match" | "final" | "group";
  icon: ReactNode;
  title: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  href?: string;
}) {
  const head = (
    <div
      className={cn(
        "flex h-9 items-center gap-2 px-3 [&>svg]:size-4 [&>svg]:shrink-0",
        tone === "final" ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200" : tone === "group" ? "bg-primary-soft text-primary-soft-foreground" : "bg-surface-muted",
      )}
    >
      {icon}
      <div className="min-w-0 flex-1 truncate text-sm font-bold">{title}</div>
      {aside}
    </div>
  );
  const cls = cn("absolute overflow-hidden rounded-2xl border-2 bg-surface shadow-card transition-shadow", ring, href && "hover:border-primary/60");
  if (href)
    return (
      <Link id={`box-${id}`} href={href} className={cls} style={style}>
        {head}
        {children}
      </Link>
    );
  return (
    <div id={`box-${id}`} className={cls} style={style}>
      {head}
      {children}
    </div>
  );
}

const STATUS_PILL: Record<MatchListItem["status"], { label: string; cls: string }> = {
  scheduled: { label: "Upcoming", cls: "bg-surface text-muted-foreground" },
  live: { label: "Live", cls: "bg-accent text-white dark:text-black" },
  "innings-break": { label: "Break", cls: "bg-warning-soft text-warning-soft-foreground" },
  completed: { label: "Result", cls: "bg-primary-soft text-primary-soft-foreground" },
  abandoned: { label: "Abandoned", cls: "bg-surface text-muted-foreground" },
};

function MatchBox({
  id,
  style,
  ring,
  label,
  final,
  editing,
  canvas,
  col,
  labels,
  teams,
  armed,
  live,
  liveLabels,
  onTapSlot,
  onClearSlot,
  onDropSlot,
  onRemove,
}: {
  id: string;
  style: React.CSSProperties;
  ring: string;
  label: string;
  final: boolean;
  editing: boolean;
  canvas: DrawCanvas;
  col: number;
  labels: Map<string, string>;
  teams: Map<string, BoardTeam>;
  armed: boolean;
  live?: MatchListItem;
  liveLabels?: { a: string; b: string };
  onTapSlot: (slot: SlotName) => void;
  onClearSlot: (slot: SlotName) => void;
  onDropSlot: (slot: SlotName, e: DragEvent) => void;
  onRemove: () => void;
}) {
  const status = live ? STATUS_PILL[live.status] : null;
  return (
    <BoxShell
      id={id}
      style={{ ...style, height: MATCH_H }}
      ring={ring}
      tone={final ? "final" : "match"}
      icon={final ? <Trophy /> : <Swords />}
      title={label}
      href={!editing && live ? `/matches/${id}` : undefined}
      aside={
        editing ? (
          <button type="button" onClick={onRemove} className="grid size-7 place-items-center rounded-lg opacity-60 hover:bg-black/10 hover:opacity-100" aria-label={`Delete ${label}`}>
            <Trash2 className="size-4" />
          </button>
        ) : (
          status && (
            <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", status.cls)}>
              {live?.status === "live" && <Radio className="size-3 animate-pulse" />}
              {status.label}
            </span>
          )
        )
      }
    >
      <div className="flex flex-col gap-1.5 px-2 pt-2">
        {(["a", "b"] as const).map((slot) => {
          const e = slotEdge(canvas, id, slot);
          const src = e ? sourceOfEdge(canvas, e) : null;
          const bye = !!src && "team" in src && col > 0;
          if (!editing) {
            const team = slot === "a" ? live?.teamA : live?.teamB;
            const score = team ? live?.scores.find((s) => s.teamId === team.id) : undefined;
            const won = !!team && live?.result?.winnerTeamId === team.id;
            const lost = !!team && live?.status === "completed" && !!live.result?.winnerTeamId && !won;
            return (
              <div key={slot} className={cn("flex h-10 items-center gap-2 rounded-xl px-1.5", won && "bg-primary-soft", lost && "opacity-55")}>
                {team ? (
                  <TeamBadge colour={team.colour} icon={team.icon} size="xs" />
                ) : (
                  <span className="grid size-7 shrink-0 place-items-center rounded-lg border-2 border-dashed border-border text-xs text-muted-foreground">?</span>
                )}
                <span className={cn("min-w-0 flex-1 truncate text-sm", team ? "font-semibold" : "text-muted-foreground italic")}>
                  {team?.name ?? (slot === "a" ? liveLabels?.a : liveLabels?.b) ?? "To be decided"}
                </span>
                {bye && <ByeChip />}
                {score && (
                  <span className="text-sm font-bold tabular-nums">
                    {score.runs}/{score.wickets}
                  </span>
                )}
                {won && <Check className="size-4 text-primary" strokeWidth={3} aria-label="Winner" />}
              </div>
            );
          }
          const team = src && "team" in src ? teams.get(src.team) : null;
          return (
            <div key={slot} className="flex h-10 items-stretch gap-1">
              <button
                type="button"
                onClick={() => onTapSlot(slot)}
                onDragOver={(ev) => {
                  if (ev.dataTransfer.types.includes("application/x-crease-team")) ev.preventDefault();
                }}
                onDrop={(ev) => onDropSlot(slot, ev)}
                className={cn(
                  "flex min-w-0 flex-1 items-center gap-2 rounded-xl px-1.5 text-left text-sm transition",
                  src ? "bg-surface-muted font-semibold hover:bg-primary-soft/60" : "border-2 border-dashed text-muted-foreground",
                  !src && (armed ? "animate-pulse border-primary bg-primary-soft/50 text-primary-soft-foreground" : "border-border hover:border-primary/50"),
                )}
                aria-label={src ? `Change slot: ${team?.name ?? sourceText(canvas, src, labels)}` : "Fill this slot"}
              >
                {team ? (
                  <TeamBadge colour={team.colour} icon={team.icon} size="xs" />
                ) : src ? (
                  <ArrowRight className={cn("ml-1 size-4 shrink-0", "loser" in src ? "text-muted-foreground" : "text-primary")} />
                ) : (
                  <Plus className="ml-1 size-4 shrink-0" />
                )}
                <span className="min-w-0 flex-1 truncate">{team ? team.name : src ? sourceText(canvas, src, labels) : armed ? "Put the team here" : "Tap to fill"}</span>
                {bye && <ByeChip />}
              </button>
              {src && (
                <button type="button" onClick={() => onClearSlot(slot)} className="grid w-8 shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-accent-soft hover:text-accent" aria-label="Empty this slot">
                  <X className="size-4" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </BoxShell>
  );
}

function ByeChip() {
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-warning-soft px-1.5 py-0.5 text-[10px] font-bold text-warning-soft-foreground uppercase">
      <SkipForward className="size-3" /> Bye
    </span>
  );
}

function GroupBox({
  id,
  name,
  style,
  ring,
  editing,
  members,
  teams,
  table,
  fixtures,
  error,
  onRename,
  onRemove,
  onAdd,
  onDropTeam,
  onRemoveTeam,
}: {
  id: string;
  name: string;
  style: React.CSSProperties;
  ring: string;
  editing: boolean;
  members: string[];
  teams: Map<string, BoardTeam>;
  table?: { rows: TableRow[]; complete: boolean };
  fixtures: MatchListItem[];
  error?: string;
  onRename: (name: string) => void;
  onRemove: () => void;
  onAdd: () => void;
  onDropTeam: (e: DragEvent) => void;
  onRemoveTeam: (teamId: string) => void;
}) {
  const rows = editing ? members : (table?.rows.map((r) => r.teamId) ?? members);
  const stat = new Map(table?.rows.map((r) => [r.teamId, r]) ?? []);
  return (
    <BoxShell
      id={id}
      style={style}
      ring={ring}
      tone="group"
      icon={<Grid2x2 />}
      title={
        editing ? (
          <label className="flex items-center gap-1">
            Group
            <input value={name} onChange={(e) => onRename(e.target.value)} aria-label="Group name" className="w-full min-w-0 rounded-md bg-transparent px-1 font-bold outline-none focus:bg-surface" />
          </label>
        ) : (
          `Group ${name}`
        )
      }
      aside={
        editing ? (
          <button type="button" onClick={onRemove} className="grid size-7 place-items-center rounded-lg opacity-60 hover:bg-black/10 hover:opacity-100" aria-label={`Delete group ${name}`}>
            <Trash2 className="size-4" />
          </button>
        ) : (
          table?.complete && <span className="text-[11px] font-semibold">Final</span>
        )
      }
    >
      <div
        className="px-2"
        style={{ paddingTop: PAD, paddingBottom: PAD }}
        onDragOver={(ev) => {
          if (editing && ev.dataTransfer.types.includes("application/x-crease-team")) ev.preventDefault();
        }}
        onDrop={onDropTeam}
      >
        {rows.map((t, i) => {
          const tm = teams.get(t);
          const r = stat.get(t);
          return (
            <div key={t} className="flex items-center gap-2 px-1 text-sm" style={{ height: ROW }}>
              <span className="w-7 shrink-0 text-xs font-semibold text-muted-foreground">{ordinal(i + 1)}</span>
              {tm && <TeamBadge colour={tm.colour} icon={tm.icon} size="xs" className="size-6 rounded-md [&_svg]:size-3.5" />}
              <span className="min-w-0 flex-1 truncate font-medium">{tm?.name}</span>
              {editing ? (
                <button type="button" onClick={() => onRemoveTeam(t)} className="grid size-6 place-items-center rounded-md text-muted-foreground hover:bg-accent-soft hover:text-accent" aria-label={`Take ${tm?.name} out of the group`}>
                  <X className="size-3.5" />
                </button>
              ) : (
                r && (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {r.played}P · <strong className="text-foreground">{r.points}</strong> pts
                  </span>
                )
              )}
            </div>
          );
        })}
        {editing && (
          <button
            type="button"
            onClick={onAdd}
            className="flex w-full items-center gap-2 rounded-lg border-2 border-dashed border-border px-2 text-sm text-muted-foreground hover:border-primary/50"
            style={{ height: ROW - 4, marginTop: 2 }}
          >
            <Plus className="size-4" /> Add team
          </button>
        )}
        {!editing && fixtures.length > 0 && (
          <div className="mt-2 border-t border-border pt-1">
            {fixtures.map((m) => (
              <Link key={m.id} href={`/matches/${m.id}`} className="flex items-center gap-1.5 rounded-md px-1 text-xs hover:bg-surface-muted" style={{ height: 28 }}>
                <span className="min-w-0 flex-1 truncate">
                  <span className={cn(m.result?.winnerTeamId === m.teamA?.id && "font-bold")}>{m.teamA?.shortName ?? "?"}</span> v{" "}
                  <span className={cn(m.result?.winnerTeamId === m.teamB?.id && "font-bold")}>{m.teamB?.shortName ?? "?"}</span>
                </span>
                <span className={cn("shrink-0 rounded-full px-1.5 font-semibold", STATUS_PILL[m.status].cls)}>{STATUS_PILL[m.status].label}</span>
              </Link>
            ))}
          </div>
        )}
      </div>
      {error && <p className="absolute inset-x-0 bottom-0 border-t border-border bg-accent-soft px-3 py-1 text-xs font-medium text-accent-soft-foreground">{error}</p>}
    </BoxShell>
  );
}

// ─── Slot picker ────────────────────────────────────────────────────────────

function SlotPicker({
  picker,
  canvas,
  teams,
  labels,
  onClose,
  onPick,
  onClear,
}: {
  picker: Picker;
  canvas: DrawCanvas;
  teams: Map<string, BoardTeam>;
  labels: Map<string, string>;
  onClose: () => void;
  onPick: (s: SlotSource) => void;
  onClear: () => void;
}) {
  const choices = picker?.kind === "slot" ? slotChoices(canvas, picker.matchId, picker.slot) : null;
  const placed = placedTeamIds(canvas);
  const teamIds = choices?.teams ?? [...teams.keys()].filter((t) => !placed.has(t));
  const filled = picker?.kind === "slot" && !!slotEdge(canvas, picker.matchId, picker.slot);
  const title = picker?.kind === "slot" ? `Who plays in ${labels.get(picker.matchId) ?? "this match"}?` : "Add a team to the group";
  return (
    <Modal
      open={!!picker}
      onOpenChange={(o) => !o && onClose()}
      title={title}
      description={picker?.kind === "slot" ? "Pick a team (a team placed here after round 1 gets a bye), or the winner of an earlier match." : undefined}
      footer={
        filled ? (
          <Button variant="danger-soft" onClick={onClear}>
            <X className="size-4" /> Empty this slot
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-5">
        <Section title="Teams not in the draw yet">
          {teamIds.length === 0 ? (
            <p className="text-sm text-muted-foreground">Every team is already placed. Empty a slot to move a team.</p>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {teamIds.map((t) => {
                const tm = teams.get(t);
                return (
                  <Option key={t} onClick={() => onPick({ team: t })} icon={tm && <TeamBadge colour={tm.colour} icon={tm.icon} size="xs" />}>
                    {tm?.name}
                  </Option>
                );
              })}
            </div>
          )}
        </Section>
        {choices && choices.winners.length > 0 && (
          <Section title="Winner of">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {choices.winners.map((m) => (
                <Option key={m} onClick={() => onPick({ winner: m })} icon={<Trophy className="size-5 shrink-0 text-primary" />}>
                  {labels.get(m) ?? "Match"}
                </Option>
              ))}
            </div>
          </Section>
        )}
        {choices && choices.groups.length > 0 && (
          <Section title="Group places">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {choices.groups.flatMap((g) =>
                g.positions.map((p) => (
                  <Option key={`${g.id}-${p}`} onClick={() => onPick({ group: g.id, position: p })} icon={<Grid2x2 className="size-4 shrink-0 text-warning" />}>
                    {ordinal(p)} in {g.name}
                  </Option>
                )),
              )}
            </div>
          </Section>
        )}
        {choices && choices.losers.length > 0 && (
          <Section title="Loser of (for a 3rd-place play-off)">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {choices.losers.map((m) => (
                <Option key={m} onClick={() => onPick({ loser: m })} icon={<ArrowRight className="size-4 shrink-0 text-muted-foreground" />}>
                  {labels.get(m) ?? "Match"}
                </Option>
              ))}
            </div>
          </Section>
        )}
      </div>
    </Modal>
  );
}

function Option({ children, onClick, icon }: { children: ReactNode; onClick: () => void; icon: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-12 w-full items-center gap-2.5 rounded-2xl border-2 border-border bg-surface px-2.5 text-left text-sm font-semibold transition hover:border-primary/50"
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </button>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h4 className="mb-2 text-xs font-bold tracking-wide text-muted-foreground uppercase">{title}</h4>
      {children}
    </section>
  );
}

// ─── Checks ─────────────────────────────────────────────────────────────────

function IssueList({ errors, warnings, summary, onShow }: { errors: DrawIssue[]; warnings: DrawIssue[]; summary: string | null; onShow: (id?: string) => void }) {
  if (errors.length === 0 && warnings.length === 0) {
    return (
      <p className="flex items-center gap-2 rounded-2xl bg-primary-soft p-3 text-sm font-medium text-primary-soft-foreground" role="status">
        <CircleCheck className="size-5 shrink-0" /> Ready to publish{summary ? `: ${summary}.` : "."}
      </p>
    );
  }
  return (
    <ul className="space-y-1.5" aria-label="Draw checks">
      {[...errors, ...warnings].map((i, k) => (
        <li key={k}>
          <button
            type="button"
            onClick={() => onShow(i.nodeId)}
            className={cn(
              "flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium",
              i.level === "error" ? "bg-accent-soft text-accent-soft-foreground" : "bg-warning-soft text-warning-soft-foreground",
            )}
          >
            {i.level === "error" ? <CircleAlert className="size-4 shrink-0" /> : <TriangleAlert className="size-4 shrink-0" />}
            <span className="flex-1">{i.message}</span>
            {i.nodeId && !i.nodeId.startsWith("team:") && <span className="text-xs opacity-70">Show</span>}
          </button>
        </li>
      ))}
      {errors.length === 0 && summary && <li className="px-1 text-sm text-muted-foreground">Publishing creates {summary}. Teams not in the draw won&apos;t play.</li>}
    </ul>
  );
}
