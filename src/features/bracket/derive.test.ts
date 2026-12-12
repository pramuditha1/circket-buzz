import { describe, expect, it } from "vitest";
import type { PublicMatchCard, PublicSide } from "@/contracts/public";
import { buildBracket, COLUMN_WIDTH, ROW_PITCH, type MatchNode } from "./derive";

const team = (id: string): PublicSide => ({ teamId: id, label: id, team: null, from: null });
const from = (matchNo: number, take: "winner" | "loser" = "winner"): PublicSide => ({
  teamId: null,
  label: `${take === "winner" ? "Winner" : "Loser"} of Match ${matchNo}`,
  team: null,
  from: { matchNo, take },
});

function card(matchNo: number, round: number, sides: [PublicSide, PublicSide], extra: Partial<PublicMatchCard> = {}): PublicMatchCard {
  return {
    id: `id-${matchNo}`,
    version: 1,
    matchNo,
    stage: round === 1 ? "Group A" : "Final",
    round,
    groupName: null,
    sides,
    status: "scheduled",
    result: null,
    scheduledAt: null,
    venue: null,
    scores: [],
    tournament: null,
    ...extra,
  };
}

const matchNodes = (nodes: ReturnType<typeof buildBracket>["nodes"]) => nodes.filter((n): n is MatchNode => n.type === "match");

describe("buildBracket", () => {
  it("puts each round in its own column", () => {
    const { nodes } = buildBracket({
      matches: [card(1, 1, [team("a"), team("b")]), card(2, 1, [team("c"), team("d")]), card(3, 2, [from(1), from(2)])],
    });
    const byId = new Map(matchNodes(nodes).map((n) => [n.id, n]));
    expect(byId.get("m-1")!.position.x).toBe(0);
    expect(byId.get("m-2")!.position.x).toBe(0);
    expect(byId.get("m-3")!.position.x).toBe(COLUMN_WIDTH);
    expect(byId.get("m-3")!.data.href).toBe("/matches/id-3");
  });

  it("centres a match between its feeders", () => {
    const { nodes } = buildBracket({
      matches: [card(1, 1, [team("a"), team("b")]), card(2, 1, [team("c"), team("d")]), card(3, 2, [from(1), from(2)])],
    });
    const byId = new Map(matchNodes(nodes).map((n) => [n.id, n]));
    expect(byId.get("m-1")!.position.y).toBe(0);
    expect(byId.get("m-2")!.position.y).toBe(ROW_PITCH);
    expect(byId.get("m-3")!.position.y).toBe(ROW_PITCH / 2);
  });

  it("removes overlaps top-down", () => {
    const { nodes } = buildBracket({
      matches: [card(1, 1, [team("a"), team("b")]), card(2, 2, [from(1), team("c")]), card(3, 2, [from(1, "loser"), team("d")])],
    });
    const byId = new Map(matchNodes(nodes).map((n) => [n.id, n]));
    expect(byId.get("m-2")!.position.y).toBe(0);
    expect(byId.get("m-3")!.position.y).toBe(ROW_PITCH);
  });

  it("draws winner and dashed loser edges into the right slot", () => {
    const { edges } = buildBracket({
      matches: [
        card(1, 1, [team("a"), team("b")]),
        card(2, 1, [team("c"), team("d")]),
        card(3, 2, [from(1), from(2)], { status: "live" }),
        card(4, 2, [from(1, "loser"), from(2, "loser")]),
      ],
    });
    const e = edges.find((x) => x.id === "e-2-3-b")!;
    expect(e).toMatchObject({ source: "m-2", target: "m-3", targetHandle: "b", label: "W", animated: true });
    const l = edges.find((x) => x.id === "e-1-4-a")!;
    expect(l).toMatchObject({ source: "m-1", target: "m-4", targetHandle: "a", label: "L", animated: false });
    expect(l.style?.strokeDasharray).toBeTruthy();
    expect(edges).toHaveLength(4);
  });

  it("stacks group blocks with labels and skips edges for picked teams", () => {
    const { nodes, edges } = buildBracket({
      matches: [
        card(1, 1, [team("a"), team("b")], { groupName: "B" }),
        card(2, 1, [team("c"), team("d")], { groupName: "A" }),
        card(3, 1, [team("e"), team("f")], { groupName: "A" }),
        card(4, 2, [team("c"), team("a")]),
      ],
    });
    const labels = nodes.filter((n) => n.type === "label");
    expect(labels.map((l) => l.data)).toEqual([{ label: "Group A" }, { label: "Group B" }]);
    const ms = matchNodes(nodes).filter((n) => n.position.x === 0);
    expect(ms.map((n) => n.id)).toEqual(["m-2", "m-3", "m-1"]);
    expect(ms[2].position.y - ms[1].position.y).toBeGreaterThan(ROW_PITCH);
    expect(edges).toHaveLength(0);
  });

  it("ignores links to unknown matches", () => {
    const { edges, nodes } = buildBracket({ matches: [card(5, 3, [from(9), team("x")])] });
    expect(edges).toHaveLength(0);
    expect(matchNodes(nodes)[0].position).toEqual({ x: 0, y: 0 });
  });
});
