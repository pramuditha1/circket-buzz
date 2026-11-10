"use client";

import {
  Background,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  getBezierPath,
  Handle,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  applyEdgeChanges,
  applyNodeChanges,
  useReactFlow,
  type Connection as RfConnection,
  type Edge,
  type EdgeChange,
  type EdgeProps,
  type Node,
  type NodeChange,
  type NodeProps,
} from "@xyflow/react";
import {
  CircleAlert,
  CircleCheck,
  CloudCheck,
  Grid2x2,
  LoaderCircle,
  Maximize2,
  Minimize2,
  Rocket,
  RotateCcw,
  Swords,
  Trash2,
  TriangleAlert,
  Trophy,
  Undo2,
  X,
} from "lucide-react";
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/modal";
import { ToggleRow } from "@/components/ui/stepper";
import { ordinal } from "@/domain/draw";
import {
  H,
  KO_STAGES,
  STAGE_LABELS,
  compileDraw,
  connect,
  connectionError,
  matchLabels,
  nextGroupName,
  positionOf,
  reconcileCanvas,
  type CanvasNode,
  type DrawCanvas,
  type DrawIssue,
  type KnockoutStage,
} from "@/domain/draw-canvas";
import { settle } from "@/lib/act";
import { cn, plural } from "@/lib/utils";
import { clearDrawAction, publishDrawAction, saveDrawDraftAction } from "@/server/actions";

export interface BuilderTeam {
  id: string;
  name: string;
  colour: string;
  icon: string;
}

/**
 * draft: building a new draw (autosaves). edit: changing a published draw
 * (publish or cancel). view: read-only picture of the published draw.
 */
export type BuilderMode = "draft" | "edit" | "view";

interface BuilderProps {
  divisionId: string;
  teams: BuilderTeam[];
  canvas: DrawCanvas | null;
  mode: BuilderMode;
  /** Called after publishing (or cancelling an edit). */
  onDone?: () => void;
}

export function DrawBuilder(props: BuilderProps) {
  return (
    <ReactFlowProvider>
      <Builder {...props} />
    </ReactFlowProvider>
  );
}

// ─── Canvas ⇄ React Flow ────────────────────────────────────────────────────

type RfNode = Node<Record<string, unknown>>;

/** React Flow has a built-in "group" node type with its own styles, so groups use "pool" on the canvas. */
const RF_TYPE = { team: "team", group: "pool", match: "match" } as const;
const fromRfType = (t: string | undefined): CanvasNode["type"] => (t === "pool" ? "group" : t === "match" ? "match" : "team");
type EdgeKind = "team" | "group" | "winner" | "loser";

function toRfNodes(canvas: DrawCanvas, readOnly: boolean): RfNode[] {
  return canvas.nodes.map((n) => ({
    id: n.id,
    type: RF_TYPE[n.type],
    position: n.position,
    data: n.data as Record<string, unknown>,
    deletable: !readOnly && n.type !== "team",
  }));
}

function edgeKind(canvas: DrawCanvas, e: { source: string; sourceHandle?: string | null }): EdgeKind {
  const s = canvas.nodes.find((n) => n.id === e.source);
  if (s?.type === "group") return "group";
  if (s?.type === "match") return e.sourceHandle === H.loser ? "loser" : "winner";
  return "team";
}

function toRfEdges(canvas: DrawCanvas, readOnly: boolean): Edge[] {
  return canvas.edges.map((e) => ({ ...e, type: "link", data: { kind: edgeKind(canvas, e) }, deletable: !readOnly, selectable: !readOnly }));
}

function toCanvas(nodes: RfNode[], edges: Edge[], doubleRoundRobin: boolean): DrawCanvas {
  return {
    version: 1,
    doubleRoundRobin,
    nodes: nodes.map((n) => ({ id: n.id, type: fromRfType(n.type), position: { x: Math.round(n.position.x), y: Math.round(n.position.y) }, data: n.data }) as CanvasNode),
    edges: edges.map((e) => ({ id: e.id, source: e.source, sourceHandle: e.sourceHandle ?? null, target: e.target, targetHandle: e.targetHandle ?? null })),
  };
}

// ─── Shared info for the custom nodes ───────────────────────────────────────

interface BuilderInfo {
  readOnly: boolean;
  teams: Map<string, BuilderTeam>;
  issues: Map<string, DrawIssue[]>;
  members: Map<string, string[]>;
  slots: Map<string, string>;
  labels: Map<string, string>;
  update: (id: string, patch: Record<string, unknown>) => void;
  remove: (id: string) => void;
}

const Info = createContext<BuilderInfo | null>(null);
const useInfo = () => use(Info)!;

function describeCanvas(canvas: DrawCanvas, teams: Map<string, BuilderTeam>) {
  const byId = new Map(canvas.nodes.map((n) => [n.id, n]));
  const labels = new Map([...matchLabels(canvas)].map(([id, v]) => [id, v.label]));
  const members = new Map<string, string[]>();
  for (const g of canvas.nodes) {
    if (g.type !== "group") continue;
    const ids = canvas.edges
      .filter((e) => e.target === g.id && byId.get(e.source)?.type === "team")
      .map((e) => byId.get(e.source)!)
      .sort((a, b) => a.position.y - b.position.y)
      .map((n) => (n.type === "team" ? n.data.teamId : ""));
    members.set(g.id, ids);
  }
  const slots = new Map<string, string>();
  for (const e of canvas.edges) {
    const s = byId.get(e.source);
    const t = byId.get(e.target);
    if (!s || t?.type !== "match") continue;
    const text =
      s.type === "team"
        ? (teams.get(s.data.teamId)?.name ?? "Team")
        : s.type === "group"
          ? `${ordinal(positionOf(e.sourceHandle) ?? 1)} in Group ${s.data.name || "?"}`
          : `${e.sourceHandle === H.loser ? "Loser" : "Winner"} of ${labels.get(s.id) ?? "match"}`;
    slots.set(`${e.target}:${e.targetHandle}`, text);
  }
  return { labels, members, slots };
}

// ─── Builder ────────────────────────────────────────────────────────────────

function Builder({ divisionId, teams, canvas: saved, mode, onDone }: BuilderProps) {
  const readOnly = mode === "view";
  const teamIds = useMemo(() => teams.map((t) => t.id), [teams]);
  const teamMap = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);
  const initial = useMemo(() => reconcileCanvas(saved, teamIds), [saved, teamIds]);

  const [nodes, setNodes] = useState<RfNode[]>(() => toRfNodes(initial, readOnly));
  const [edges, setEdges] = useState<Edge[]>(() => toRfEdges(initial, readOnly));
  const [doubleRR, setDoubleRR] = useState(initial.doubleRoundRobin);
  const [full, setFull] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<null | "reset" | "cancel" | "unpublish">(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const flow = useReactFlow();

  const canvas = useMemo(() => toCanvas(nodes, edges, doubleRR), [nodes, edges, doubleRR]);
  const snapshot = JSON.stringify(canvas);
  const [savedSnapshot, setSavedSnapshot] = useState(() => JSON.stringify(toCanvas(toRfNodes(initial, readOnly), toRfEdges(initial, readOnly), initial.doubleRoundRobin)));
  const dirty = snapshot !== savedSnapshot;

  const compiled = useMemo(
    () => compileDraw(canvas, { teamIds, newId: () => "preview", teamName: (id) => teamMap.get(id)?.name ?? "A team" }),
    [canvas, teamIds, teamMap],
  );
  const errors = compiled.issues.filter((i) => i.level === "error");
  const warnings = compiled.issues.filter((i) => i.level === "warning");
  const hasStructure = canvas.nodes.some((n) => n.type !== "team");

  // Autosave drafts a moment after the last change.
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  useEffect(() => {
    if (mode !== "draft" || !dirty) return;
    const handle = setTimeout(async () => {
      setSaveState("saving");
      const r = await settle(saveDrawDraftAction(divisionId, JSON.parse(snapshot)));
      if (r.ok) {
        setSavedSnapshot(snapshot);
        setSaveState("saved");
      } else setSaveState("idle");
    }, 900);
    return () => clearTimeout(handle);
  }, [mode, dirty, snapshot, divisionId]);

  // Warn before leaving with unsaved edits to a published draw.
  useEffect(() => {
    if (mode !== "edit" || !dirty) return;
    const stop = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stop);
    return () => window.removeEventListener("beforeunload", stop);
  }, [mode, dirty]);

  const onNodesChange = useCallback((changes: NodeChange<RfNode>[]) => setNodes((ns) => applyNodeChanges(changes, ns)), []);
  const onEdgesChange = useCallback((changes: EdgeChange[]) => setEdges((es) => applyEdgeChanges(changes, es)), []);

  const isValidConnection = useCallback((c: RfConnection | Edge) => !connectionError(canvas, c), [canvas]);
  const onConnect = useCallback(
    (c: RfConnection) => {
      const next = connect(canvas, c);
      setEdges(toRfEdges(next, false));
    },
    [canvas],
  );

  const update = useCallback((id: string, patch: Record<string, unknown>) => {
    setNodes((ns) => ns.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n)));
  }, []);
  const remove = useCallback((id: string) => void flow.deleteElements({ nodes: [{ id }] }), [flow]);

  const described = useMemo(() => describeCanvas(canvas, teamMap), [canvas, teamMap]);
  const issuesByNode = useMemo(() => {
    const m = new Map<string, DrawIssue[]>();
    for (const i of compiled.issues) if (i.nodeId) m.set(i.nodeId, [...(m.get(i.nodeId) ?? []), i]);
    return m;
  }, [compiled.issues]);
  const info: BuilderInfo = { readOnly, teams: teamMap, issues: issuesByNode, ...described, update, remove };

  // Adding boxes: drag from the palette, or tap to drop in the middle of the view.
  const addNode = useCallback(
    (kind: "group" | "match", stage: KnockoutStage, at?: { x: number; y: number }) => {
      let position = at;
      if (!position) {
        // Tapped: drop it at the free spot nearest the middle of the view.
        const r = wrapper.current?.getBoundingClientRect();
        const centre = flow.screenToFlowPosition({ x: (r?.left ?? 0) + (r?.width ?? 0) / 2, y: (r?.top ?? 0) + (r?.height ?? 0) / 2 });
        const size = { w: 240, h: kind === "group" ? 150 : 140 };
        const boxes = nodes.map((n) => ({ x: n.position.x, y: n.position.y, w: n.measured?.width ?? 240, h: n.measured?.height ?? 140 }));
        const hits = (p: { x: number; y: number }) =>
          boxes.some((b) => p.x < b.x + b.w + 16 && p.x + size.w + 16 > b.x && p.y < b.y + b.h + 16 && p.y + size.h + 16 > b.y);
        const teamEdge = Math.max(-Infinity, ...nodes.filter((n) => n.type === RF_TYPE.team).map((n) => n.position.x + (n.measured?.width ?? 192)));
        const origin = { x: Math.round(Math.max(centre.x - size.w / 2, teamEdge + 120)), y: Math.round(centre.y - size.h / 2) };
        const candidates: { x: number; y: number }[] = [];
        for (let dx = 0; dx <= 4; dx++) for (let dy = -10; dy <= 30; dy++) candidates.push({ x: origin.x + dx * 280, y: origin.y + dy * 40 });
        // Prefer the same column (scan up and down) before opening a new column to the right.
        const cost = (p: { x: number; y: number }) => Math.abs(p.x - origin.x) * 3 + Math.abs(p.y - origin.y);
        candidates.sort((p, q) => cost(p) - cost(q));
        position = candidates.find((p) => !hits(p)) ?? origin;
      }
      const id = crypto.randomUUID();
      const data = kind === "group" ? { name: nextGroupName(canvas) } : { stage };
      setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), { id, type: RF_TYPE[kind], position, data, selected: true, deletable: true }]);
    },
    [canvas, flow, nodes],
  );

  const onDrop = useCallback(
    (e: DragEvent) => {
      const raw = e.dataTransfer.getData("application/x-crease-box");
      if (!raw) return;
      e.preventDefault();
      const { kind, stage } = JSON.parse(raw) as { kind: "group" | "match"; stage: KnockoutStage };
      const p = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
      addNode(kind, stage, { x: p.x - 110, y: p.y - 40 });
    },
    [addNode, flow],
  );

  const focusNode = (id?: string) => {
    if (!id) return;
    setNodes((ns) => ns.map((n) => ({ ...n, selected: n.id === id })));
    void flow.fitView({ nodes: [{ id }], duration: 400, maxZoom: 1.2 });
  };

  function resetTo(c: DrawCanvas) {
    setNodes(toRfNodes(c, readOnly));
    setEdges(toRfEdges(c, readOnly));
    setDoubleRR(c.doubleRoundRobin);
    requestAnimationFrame(() => void flow.fitView({ duration: 300 }));
  }

  async function publish() {
    setBusy(true);
    const r = await settle(publishDrawAction(divisionId, canvas), {
      success: (d) => `Draw published: ${plural(d.fixtures, "fixture")}`,
    });
    setBusy(false);
    if (r.ok) {
      setSavedSnapshot(snapshot);
      onDone?.();
    }
  }

  const fixtureSummary = useMemo(() => {
    if (errors.length) return null;
    const groupGames = compiled.fixtures.filter((f) => f.stage === "group" || f.stage === "league").length;
    const ko = compiled.fixtures.length - groupGames;
    return [groupGames && `${plural(groupGames, compiled.format === "league" ? "league match" : "group match", compiled.format === "league" ? "league matches" : "group matches")}`, ko && plural(ko, "knockout match", "knockout matches")]
      .filter(Boolean)
      .join(" + ");
  }, [compiled, errors.length]);

  return (
    <Info value={info}>
      <div
        className={cn(
          "flex flex-col gap-3",
          full && "fixed inset-0 z-50 bg-background p-3 sm:p-4",
        )}
      >
        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            <PaletteButton kind="group" stage="round" icon={<Grid2x2 />} label="Group" onAdd={addNode} />
            <PaletteButton kind="match" stage="round" icon={<Swords />} label="Match" onAdd={addNode} />
            <PaletteButton kind="match" stage="semifinal" icon={<Swords />} label="Semi-final" onAdd={addNode} />
            <PaletteButton kind="match" stage="final" icon={<Trophy />} label="Final" onAdd={addNode} />
            <span className="ml-auto inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground" aria-live="polite">
              {mode === "draft" &&
                (saveState === "saving" ? (
                  <>
                    <LoaderCircle className="size-4 animate-spin" /> Saving…
                  </>
                ) : !dirty && saveState === "saved" ? (
                  <>
                    <CloudCheck className="size-4" /> Draft saved
                  </>
                ) : null)}
              {mode === "edit" && dirty && "Unpublished changes"}
            </span>
            <Button variant="ghost" size="icon-sm" aria-label={full ? "Exit full screen" : "Full screen"} onClick={() => setFull((f) => !f)}>
              {full ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
            </Button>
          </div>
        )}

        <div
          ref={wrapper}
          className={cn(
            "relative overflow-hidden rounded-3xl border border-border bg-background",
            full ? "min-h-0 flex-1" : readOnly ? "h-[min(60vh,560px)] min-h-[380px]" : "h-[min(72vh,720px)] min-h-[460px]",
          )}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("application/x-crease-box")) {
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
            }
          }}
          onDrop={onDrop}
        >
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            isValidConnection={isValidConnection}
            nodesDraggable={!readOnly}
            nodesConnectable={!readOnly}
            elementsSelectable={!readOnly}
            deleteKeyCode={readOnly ? null : ["Backspace", "Delete"]}
            connectionRadius={36}
            fitView
            fitViewOptions={{ padding: 0.2, maxZoom: 1.1 }}
            minZoom={0.2}
            maxZoom={2}
            proOptions={{ hideAttribution: true }}
            aria-label="Draw canvas"
          >
            <Background gap={22} size={1.5} />
            <Controls showInteractive={false} position="bottom-left" />
            {!readOnly && !hasStructure && (
              <Panel position="top-center" className="max-w-sm rounded-2xl border border-border bg-surface p-3 text-center text-sm shadow-card">
                <p className="font-semibold">Build your draw</p>
                <p className="mt-1 text-muted-foreground">
                  Add a <strong>Group</strong> or a <strong>Match</strong>, then drag from a team&apos;s dot to a slot. Link a match&apos;s{" "}
                  <strong>Winner</strong> to the next round.
                </p>
              </Panel>
            )}
          </ReactFlow>
        </div>

        {!readOnly && (
          <div className="space-y-3">
            {canvas.nodes.some((n) => n.type === "group") && (
              <ToggleRow label="Teams in a group play each other twice" checked={doubleRR} onChange={setDoubleRR} />
            )}
            <IssueList errors={errors} warnings={warnings} onFocus={focusNode} summary={fixtureSummary} />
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
                hasStructure && (
                  <Button variant="ghost" className="ml-auto" onClick={() => setConfirm("reset")}>
                    <RotateCcw className="size-4" /> Start over
                  </Button>
                )
              )}
            </div>
          </div>
        )}
      </div>

      <Confirm
        open={confirm === "reset"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Start the draw again?"
        description="All groups, matches and links are removed. Teams stay on the canvas."
        confirmLabel="Start over"
        icon={<RotateCcw className="size-6" />}
        onConfirm={() => {
          resetTo(reconcileCanvas(null, teamIds));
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
        description="Its fixtures are removed (no match has started, so no scores are lost). The canvas is kept as a draft."
        confirmLabel="Unpublish"
        icon={<RotateCcw className="size-6" />}
        onConfirm={async () => {
          if ((await settle(clearDrawAction(divisionId), { success: "Draw unpublished" })).ok) {
            setConfirm(null);
            onDone?.();
          }
        }}
      />
    </Info>
  );
}

function PaletteButton({
  kind,
  stage,
  icon,
  label,
  onAdd,
}: {
  kind: "group" | "match";
  stage: KnockoutStage;
  icon: React.ReactNode;
  label: string;
  onAdd: (kind: "group" | "match", stage: KnockoutStage) => void;
}) {
  return (
    <button
      type="button"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("application/x-crease-box", JSON.stringify({ kind, stage }));
        e.dataTransfer.effectAllowed = "copy";
      }}
      onClick={() => onAdd(kind, stage)}
      title={`Drag onto the canvas, or tap to add a ${label.toLowerCase()}`}
      className="inline-flex h-11 cursor-grab items-center gap-2 rounded-xl border border-dashed border-primary/50 bg-primary-soft px-3.5 text-sm font-semibold text-primary-soft-foreground transition hover:brightness-95 active:cursor-grabbing dark:hover:brightness-125 [&_svg]:size-4"
    >
      {icon} {label}
    </button>
  );
}

function IssueList({
  errors,
  warnings,
  onFocus,
  summary,
}: {
  errors: DrawIssue[];
  warnings: DrawIssue[];
  onFocus: (id?: string) => void;
  summary: string | null;
}) {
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
            onClick={() => onFocus(i.nodeId)}
            className={cn(
              "flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium",
              i.level === "error" ? "bg-accent-soft text-accent-soft-foreground" : "bg-warning-soft text-warning-soft-foreground",
            )}
          >
            {i.level === "error" ? <CircleAlert className="size-4 shrink-0" /> : <TriangleAlert className="size-4 shrink-0" />}
            <span className="flex-1">{i.message}</span>
            {i.nodeId && <span className="text-xs opacity-70">Show</span>}
          </button>
        </li>
      ))}
      {errors.length === 0 && summary && (
        <li className="px-1 text-sm text-muted-foreground">
          Publishing creates {summary}. Teams not linked to anything won&apos;t play.
        </li>
      )}
    </ul>
  );
}

// ─── Custom nodes ───────────────────────────────────────────────────────────

function issueRing(issues: DrawIssue[] | undefined, selected: boolean) {
  if (issues?.some((i) => i.level === "error")) return "border-accent";
  if (selected) return "border-primary";
  if (issues?.length) return "border-warning";
  return "border-border";
}

function TeamBox({ id, data, selected }: NodeProps<RfNode>) {
  const { teams, issues, readOnly } = useInfo();
  const team = teams.get(data.teamId as string);
  if (!team) return null;
  return (
    <div className={cn("flex h-12 w-48 items-center gap-2 rounded-2xl border-2 bg-surface pr-4 pl-1.5 shadow-card", issueRing(issues.get(id), !!selected))}>
      <TeamBadge colour={team.colour} icon={team.icon} size="xs" />
      <span className="min-w-0 flex-1 truncate text-sm font-semibold">{team.name}</span>
      <Handle type="source" position={Position.Right} id={H.out} isConnectable={!readOnly} aria-label={`Link ${team.name}`} />
    </div>
  );
}

function NodeShell({
  id,
  selected,
  title,
  icon,
  tone,
  children,
}: {
  id: string;
  selected: boolean;
  title: React.ReactNode;
  icon: React.ReactNode;
  tone: "group" | "match" | "final";
  children: React.ReactNode;
}) {
  const { issues, readOnly, remove } = useInfo();
  const mine = issues.get(id);
  return (
    <div className={cn("w-60 rounded-2xl border-2 bg-surface shadow-card", issueRing(mine, selected))}>
      <div
        className={cn(
          "flex items-center gap-2 rounded-t-[14px] px-3 py-2 [&>svg]:size-4 [&>svg]:shrink-0",
          tone === "final" ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200" : tone === "group" ? "bg-primary-soft text-primary-soft-foreground" : "bg-surface-muted",
        )}
      >
        {icon}
        <div className="min-w-0 flex-1">{title}</div>
        {!readOnly && (
          <button type="button" onClick={() => remove(id)} className="nodrag grid size-7 place-items-center rounded-lg opacity-60 hover:bg-black/10 hover:opacity-100" aria-label="Delete box">
            <Trash2 className="size-4" />
          </button>
        )}
      </div>
      {children}
      {mine?.some((i) => i.level === "error") && (
        <p className="border-t border-border px-3 py-1.5 text-xs font-medium text-accent">{mine.find((i) => i.level === "error")!.message}</p>
      )}
    </div>
  );
}

function GroupBox({ id, data, selected }: NodeProps<RfNode>) {
  const { teams, members, readOnly, update } = useInfo();
  const list = members.get(id) ?? [];
  const places = Math.max(2, list.length);
  return (
    <NodeShell
      id={id}
      selected={!!selected}
      tone="group"
      icon={<Grid2x2 />}
      title={
        <label className="flex items-center gap-1 text-sm font-bold">
          Group
          {readOnly ? (
            <span>{data.name as string}</span>
          ) : (
            <input
              value={data.name as string}
              onChange={(e) => update(id, { name: e.target.value.slice(0, 24) })}
              aria-label="Group name"
              className="nodrag w-full min-w-0 rounded-md bg-transparent px-1 font-bold outline-none focus:bg-surface"
            />
          )}
        </label>
      }
    >
      <div className="relative">
        <Handle type="target" position={Position.Left} id={H.in} isConnectable={!readOnly} style={{ top: 22 }} aria-label="Add a team to this group" />
        <div className="grid grid-cols-[1fr_auto] gap-x-2 px-3 py-2">
          <ul className="min-w-0 space-y-1 text-sm">
            {list.length === 0 ? (
              <li className="text-muted-foreground">Drag teams here</li>
            ) : (
              list.map((t) => {
                const tm = teams.get(t);
                return (
                  <li key={t} className="flex items-center gap-1.5 truncate">
                    {tm && <TeamBadge colour={tm.colour} icon={tm.icon} size="xs" className="size-5 rounded-md [&_svg]:size-3" />}
                    <span className="truncate">{tm?.name}</span>
                  </li>
                );
              })
            )}
          </ul>
          <ul className="space-y-1 text-right text-xs font-semibold text-muted-foreground">
            {Array.from({ length: places }, (_, i) => (
              <li key={i} className="relative flex h-6 items-center justify-end pr-2">
                {ordinal(i + 1)}
                <Handle type="source" position={Position.Right} id={H.pos(i + 1)} isConnectable={!readOnly} style={{ right: -14 }} aria-label={`${ordinal(i + 1)} place`} />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </NodeShell>
  );
}

function MatchBox({ id, data, selected }: NodeProps<RfNode>) {
  const { slots, labels, readOnly, update } = useInfo();
  const stage = data.stage as KnockoutStage;
  const label = labels.get(id) ?? STAGE_LABELS[stage];
  return (
    <NodeShell
      id={id}
      selected={!!selected}
      tone={stage === "final" ? "final" : "match"}
      icon={stage === "final" ? <Trophy /> : <Swords />}
      title={
        readOnly ? (
          <span className="block truncate text-sm font-bold">{label}</span>
        ) : (
          <select
            value={stage}
            onChange={(e) => update(id, { stage: e.target.value })}
            aria-label="Match type"
            className="nodrag w-full cursor-pointer rounded-md bg-transparent text-sm font-bold outline-none"
          >
            {KO_STAGES.map((s) => (
              <option key={s} value={s}>
                {STAGE_LABELS[s]}
              </option>
            ))}
          </select>
        )
      }
    >
      {!readOnly && <p className="truncate px-3 pt-1.5 text-xs text-muted-foreground">{label}</p>}
      <div className="grid grid-cols-[1fr_auto] gap-x-2 px-3 py-2">
        <div className="min-w-0 space-y-1">
          {(["a", "b"] as const).map((slot) => {
            const text = slots.get(`${id}:${slot}`);
            return (
              <div key={slot} className="relative flex h-8 items-center">
                <Handle type="target" position={Position.Left} id={slot} isConnectable={!readOnly} style={{ left: -14 }} aria-label={`Slot ${slot.toUpperCase()}`} />
                <span
                  className={cn(
                    "w-full truncate rounded-lg px-2 py-1 text-sm",
                    text ? "bg-surface-muted font-semibold" : "border border-dashed border-border text-muted-foreground",
                  )}
                >
                  {text ?? "Empty slot"}
                </span>
              </div>
            );
          })}
        </div>
        <div className="space-y-1 text-xs font-semibold">
          {([H.winner, H.loser] as const).map((h) => (
            <div key={h} className={cn("relative flex h-8 items-center justify-end pr-2", h === H.winner ? "text-primary" : "text-muted-foreground")}>
              {h === H.winner ? "Winner" : "Loser"}
              <Handle type="source" position={Position.Right} id={h} isConnectable={!readOnly} style={{ right: -14 }} aria-label={h === H.winner ? "Winner goes to" : "Loser goes to"} />
            </div>
          ))}
        </div>
      </div>
    </NodeShell>
  );
}

// ─── Links ──────────────────────────────────────────────────────────────────

function LinkEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, selected }: EdgeProps) {
  const { readOnly } = useInfo();
  const flow = useReactFlow();
  const [path] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  // The remove button sits just outside the slot the link plugs into: a box never covers it there.
  const bx = targetX - 30;
  const by = targetY;
  const kind = (data?.kind as EdgeKind) ?? "team";
  const stroke = kind === "winner" ? "var(--primary)" : kind === "loser" ? "var(--muted-foreground)" : kind === "group" ? "var(--warning)" : "var(--muted-foreground)";
  return (
    <>
      <BaseEdge id={id} path={path} style={{ stroke: selected ? "var(--foreground)" : stroke, strokeWidth: selected ? 3 : 2, strokeDasharray: kind === "loser" ? "6 5" : undefined }} />
      {!readOnly && selected && (
        <EdgeLabelRenderer>
          <button
            type="button"
            onClick={() => void flow.deleteElements({ edges: [{ id }] })}
            className="nodrag nopan pointer-events-auto absolute grid size-8 place-items-center rounded-full border border-border bg-surface text-accent shadow-card"
            style={{ transform: `translate(-50%, -50%) translate(${bx}px, ${by}px)` }}
            aria-label="Remove link"
          >
            <X className="size-4" />
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const NODE_TYPES = { [RF_TYPE.team]: TeamBox, [RF_TYPE.group]: GroupBox, [RF_TYPE.match]: MatchBox };
const EDGE_TYPES = { link: LinkEdge };
