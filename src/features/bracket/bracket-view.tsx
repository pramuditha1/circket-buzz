"use client";

import "@xyflow/react/dist/style.css";
import { Controls, ReactFlow, type NodeTypes } from "@xyflow/react";
import { useMemo } from "react";
import type { PublicMatchCard } from "@/contracts/public";
import { cn } from "@/lib/utils";
import { buildBracket } from "./derive";
import { LabelNodeView, MatchNodeView } from "./match-node";

const nodeTypes: NodeTypes = { match: MatchNodeView, label: LabelNodeView };

/**
 * Read-only bracket (React Flow), derived from the matches. Pinch/drag to move around,
 * tap a match to open it. Props kept simple so admin pages can reuse it.
 */
export function BracketView({ matches, className }: { matches: PublicMatchCard[]; className?: string }) {
  const { nodes, edges } = useMemo(() => buildBracket({ matches }), [matches]);

  if (matches.length === 0) {
    return (
      <p className={cn("rounded-3xl border-2 border-dashed border-border p-8 text-center text-muted-foreground", className)}>
        The bracket appears when matches are added.
      </p>
    );
  }

  return (
    <div className={cn("h-[60vh] min-h-80 overflow-hidden rounded-3xl border border-border bg-background", className)}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.08, maxZoom: 1, minZoom: 0.55 }}
        minZoom={0.3}
        maxZoom={1.6}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        panOnDrag
        panOnScroll
        zoomOnPinch
        zoomOnDoubleClick={false}
        aria-label="Bracket"
      >
        <Controls showInteractive={false} position="bottom-right" />
      </ReactFlow>
    </div>
  );
}
