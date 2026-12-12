import type { Edge, Node } from "@xyflow/react";
import type { PublicMatchCard } from "@/contracts/public";

/**
 * Read-only bracket derived from the matches (docs/v2/03-ARCHITECTURE.md §7.1). Pure: no React.
 * Columns = distinct `round` values; rows = group blocks or centred between feeder matches;
 * edges = "Winner/Loser of Match N" sides.
 */

export const COLUMN_WIDTH = 280;
export const ROW_PITCH = 120;
export const GROUP_GAP = 40;
export const LABEL_HEIGHT = 36;
export const NODE_WIDTH = 236;

export interface BracketInput {
  matches: PublicMatchCard[];
}

export type MatchNodeData = { card: PublicMatchCard; href: string };
export type LabelNodeData = { label: string };

export type MatchNode = Node<MatchNodeData, "match">;
export type LabelNode = Node<LabelNodeData, "label">;
export type BracketNode = MatchNode | LabelNode;

export function nodeId(m: Pick<PublicMatchCard, "matchNo" | "id">): string {
  return m.matchNo !== null ? `m-${m.matchNo}` : `m-${m.id}`;
}

export function buildBracket(input: BracketInput): { nodes: BracketNode[]; edges: Edge[] } {
  const matches = [...input.matches].sort((a, b) => (a.matchNo ?? 1e9) - (b.matchNo ?? 1e9));
  const byNo = new Map<number, PublicMatchCard>();
  for (const m of matches) if (m.matchNo !== null) byNo.set(m.matchNo, m);

  const rounds = [...new Set(matches.map((m) => m.round ?? 1))].sort((a, b) => a - b);
  const yOf = new Map<string, number>(); // node id → y
  const nodes: BracketNode[] = [];

  const pushMatch = (m: PublicMatchCard, x: number, y: number) => {
    const id = nodeId(m);
    yOf.set(id, y);
    nodes.push({
      id,
      type: "match",
      position: { x, y },
      data: { card: m, href: `/matches/${m.id}` },
      draggable: false,
      connectable: false,
      selectable: false,
      width: NODE_WIDTH,
    });
  };

  rounds.forEach((round, c) => {
    const x = c * COLUMN_WIDTH;
    const col = matches.filter((m) => (m.round ?? 1) === round);
    const grouped = col.filter((m) => m.groupName !== null);
    const others = col.filter((m) => m.groupName === null);

    if (grouped.length > 0) {
      // Group blocks, one under the other, each with a small "Group A" label.
      grouped.sort((a, b) => (a.groupName ?? "").localeCompare(b.groupName ?? "") || (a.matchNo ?? 0) - (b.matchNo ?? 0));
      let y = 0;
      let current: string | null = null;
      for (const m of grouped) {
        if (m.groupName !== current) {
          if (current !== null) y += GROUP_GAP;
          current = m.groupName;
          nodes.push({
            id: `g-${round}-${current}`,
            type: "label",
            position: { x, y },
            data: { label: groupLabel(current!) },
            draggable: false,
            connectable: false,
            selectable: false,
            width: NODE_WIDTH,
          });
          y += LABEL_HEIGHT;
        }
        pushMatch(m, x, y);
        y += ROW_PITCH;
      }
      if (others.length) y += GROUP_GAP;
      for (const m of others) {
        pushMatch(m, x, y);
        y += ROW_PITCH;
      }
      return;
    }

    // Knockout-style column: centre each match between its feeders, then remove overlaps.
    let nextFree = 0;
    const wanted = col.map((m) => {
      const feederYs = feeders(m, byNo)
        .map((f) => yOf.get(nodeId(f)))
        .filter((v): v is number => v !== undefined);
      let preferred: number;
      if (feederYs.length) preferred = feederYs.reduce((s, v) => s + v, 0) / feederYs.length;
      else preferred = nextFree;
      nextFree = Math.max(nextFree, preferred) + ROW_PITCH;
      return { m, preferred };
    });
    wanted.sort((a, b) => a.preferred - b.preferred || (a.m.matchNo ?? 0) - (b.m.matchNo ?? 0));
    let prevY = -Infinity;
    for (const w of wanted) {
      const y = Math.max(w.preferred, prevY + ROW_PITCH);
      pushMatch(w.m, x, y);
      prevY = y;
    }
  });

  const edges: Edge[] = [];
  for (const m of matches) {
    if (m.matchNo === null) continue;
    m.sides.forEach((side, i) => {
      if (!side.from) return;
      const src = byNo.get(side.from.matchNo);
      if (!src) return;
      const slot = i === 0 ? "a" : "b";
      const loser = side.from.take === "loser";
      edges.push({
        id: `e-${side.from.matchNo}-${m.matchNo}-${slot}`,
        source: nodeId(src),
        target: nodeId(m),
        targetHandle: slot,
        label: loser ? "L" : "W",
        animated: m.status === "live" || m.status === "innings-break",
        type: "smoothstep",
        style: loser ? { strokeDasharray: "6 4" } : undefined,
        selectable: false,
        focusable: false,
      });
    });
  }

  return { nodes, edges };
}

function feeders(m: PublicMatchCard, byNo: Map<number, PublicMatchCard>): PublicMatchCard[] {
  return m.sides.map((s) => (s.from ? byNo.get(s.from.matchNo) : undefined)).filter((f): f is PublicMatchCard => !!f);
}

function groupLabel(name: string): string {
  return /^group\b/i.test(name) ? name : `Group ${name}`;
}
