import { H, connect, reconcileCanvas, teamNodeId, type DrawCanvas, type KnockoutStage } from "./draw-canvas";

/**
 * Build a draw canvas in code (seed data, tests). The result is exactly what
 * the user would draw by hand, so it goes through the same compile path.
 *
 *   const s = sketch(teamIds, randomUUID);
 *   const a = s.group("A", [t1, t2, t3]);
 *   const sf = s.match("semifinal", { group: a, position: 1 }, { team: t4 });
 */
export type SlotRef = { team: string } | { group: string; position: number } | { winner: string } | { loser: string };

export function sketch(teamIds: string[], newId: () => string, opts: { doubleRoundRobin?: boolean } = {}) {
  let canvas: DrawCanvas = { ...reconcileCanvas(null, teamIds), doubleRoundRobin: !!opts.doubleRoundRobin };
  let groups = 0;
  let matches = 0;

  const link = (ref: SlotRef, target: string, targetHandle: string) => {
    const c =
      "team" in ref
        ? { source: teamNodeId(ref.team), sourceHandle: H.out }
        : "group" in ref
          ? { source: ref.group, sourceHandle: H.pos(ref.position) }
          : "winner" in ref
            ? { source: ref.winner, sourceHandle: H.winner }
            : { source: ref.loser, sourceHandle: H.loser };
    canvas = connect(canvas, { ...c, target, targetHandle });
  };

  return {
    group(name: string, members: string[]): string {
      const id = newId();
      canvas = { ...canvas, nodes: [...canvas.nodes, { id, type: "group", position: { x: 320, y: groups++ * 260 }, data: { name } }] };
      for (const t of members) link({ team: t }, id, H.in);
      return id;
    },
    match(stage: KnockoutStage, a: SlotRef, b: SlotRef, label?: string): string {
      const id = newId();
      canvas = { ...canvas, nodes: [...canvas.nodes, { id, type: "match", position: { x: 640, y: matches++ * 180 }, data: { stage, label } }] };
      link(a, id, H.a);
      link(b, id, H.b);
      return id;
    },
    get canvas(): DrawCanvas {
      return canvas;
    },
  };
}
