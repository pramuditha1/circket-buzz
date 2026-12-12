"use client";

import { Handle, Position, type NodeProps } from "@xyflow/react";
import Link from "next/link";
import { memo } from "react";
import type { PublicSide } from "@/contracts/public";
import { TeamLogo } from "@/features/public/ui/team-logo";
import { cn } from "@/lib/utils";
import type { LabelNode, MatchNode } from "./derive";
import { NODE_WIDTH } from "./derive";

const hidden = "!size-1.5 !min-h-0 !min-w-0 !border-0 !bg-transparent";

function Side({ side, score, lost }: { side: PublicSide; score?: { runs: number; wickets: number }; lost: boolean }) {
  return (
    <div className={cn("flex h-7 items-center gap-2", lost && "opacity-55")}>
      <TeamLogo team={side.team} size="xs" />
      <span className={cn("min-w-0 flex-1 truncate text-[13px] font-semibold", !side.team && "font-normal text-muted-foreground italic")}>
        {side.team?.name ?? side.label}
      </span>
      {score && (
        <span className="text-[13px] font-bold tabular-nums">
          {score.runs}/{score.wickets}
        </span>
      )}
    </div>
  );
}

/** Bracket node: "Match 3 · Semi Final", both sides with logos and scores, LIVE badge. Tap → match page. */
export const MatchNodeView = memo(function MatchNodeView({ data }: NodeProps<MatchNode>) {
  const m = data.card;
  const live = m.status === "live" || m.status === "innings-break";
  const winner = m.status === "completed" ? m.result?.winnerTeamId : undefined;
  const score = (s: PublicSide) => (s.teamId ? m.scores.find((x) => x.teamId === s.teamId) : undefined);
  return (
    <>
      <Handle id="a" type="target" position={Position.Left} style={{ top: 40 }} className={hidden} isConnectable={false} />
      <Handle id="b" type="target" position={Position.Left} style={{ top: 68 }} className={hidden} isConnectable={false} />
      <Link
        href={data.href}
        style={{ width: NODE_WIDTH }}
        className={cn(
          "block rounded-2xl border bg-surface px-3 py-2 shadow-card",
          live ? "border-accent ring-2 ring-accent/30" : "border-border",
        )}
      >
        <div className="mb-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <span className="min-w-0 flex-1 truncate font-medium">
            {m.matchNo ? `Match ${m.matchNo}` : "Match"}
            {m.stage ? ` · ${m.stage}` : ""}
          </span>
          {live && <span className="rounded-full bg-accent px-1.5 py-px text-[10px] font-bold text-white uppercase dark:text-black">Live</span>}
        </div>
        <Side side={m.sides[0]} score={score(m.sides[0])} lost={!!winner && m.sides[0].teamId !== winner} />
        <Side side={m.sides[1]} score={score(m.sides[1])} lost={!!winner && m.sides[1].teamId !== winner} />
        {m.result && <p className="mt-0.5 truncate text-[11px] font-semibold text-primary">{m.result.summary}</p>}
      </Link>
      <Handle type="source" position={Position.Right} className={hidden} isConnectable={false} />
    </>
  );
});

export const LabelNodeView = memo(function LabelNodeView({ data }: NodeProps<LabelNode>) {
  return (
    <div style={{ width: NODE_WIDTH }} className="px-1 text-xs font-bold tracking-wide text-muted-foreground uppercase">
      {data.label}
    </div>
  );
});
