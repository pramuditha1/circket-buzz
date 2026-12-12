/** Test helpers: an admin identity, teams with players, and a scoring-event builder. */
import type { AdminUser } from "@/server/auth-core";
import type { ScoringEvent } from "@/domain/match-engine";
import { NO_EXTRAS, type Extras } from "@/domain/types";
import { newClientId } from "@/lib/ids";
import { createPlayersInTeam, createTeam } from "@/server/services/teams";
import { applyMatchEvents } from "@/server/services/scoring";

export const ADMIN: AdminUser = { userId: "admin-1", username: "admin", isSuper: true, sv: 1, mustChangePassword: false };

export async function teamWithPlayers(name: string, n = 4): Promise<{ id: string; players: string[] }> {
  const t = await createTeam({ name });
  const ps = await createPlayersInTeam(
    t.id,
    Array.from({ length: n }, (_, i) => `${name} P${i + 1}`),
  );
  return { id: t.id, players: ps.map((p) => p.id) };
}

type Payload<T extends ScoringEvent["type"]> = Extract<ScoringEvent, { type: T }>["payload"];

export function event<T extends ScoringEvent["type"]>(type: T, payload: Payload<T>, seq: number, id = newClientId()): ScoringEvent {
  return { id, seq, type, at: new Date().toISOString(), payload } as ScoringEvent;
}

export const runs = (batRuns: number, extras: Partial<Extras> = {}) => ({ batRuns, extras: { ...NO_EXTRAS, ...extras } });

/** Sends events one batch at a time, tracking the server version like the outbox does. */
export class TestScorer {
  version = 0;
  constructor(public matchId: string, public by: AdminUser = ADMIN) {}
  build<T extends ScoringEvent["type"]>(type: T, payload: Payload<T>, offset = 0): ScoringEvent {
    return event(type, payload, this.version + offset);
  }
  async send<T extends ScoringEvent["type"]>(type: T, payload: Payload<T>) {
    const r = await applyMatchEvents(this.matchId, { baseVersion: this.version, events: [this.build(type, payload)] }, this.by);
    if (r.status !== 200) throw new Error(`${type} → ${r.status} ${JSON.stringify((r.body as { error?: string }).error)}`);
    this.version = (r.body as { version: number }).version;
    return r;
  }
}

export const QUICK_RULES = {
  oversPerInnings: 1,
  playersPerSide: 4,
  maxOversPerBowler: 1,
  wideRuns: 1,
  noBallRuns: 1,
  freeHit: true,
  lastManStands: false,
  retireAtRuns: null,
};

/** Plays a 1-over match: A bats first and scores 6; `winner` decides the chase ("tie" = B also scores 6). */
export async function playQuickMatch(
  s: TestScorer,
  a: { id: string; players: string[] },
  b: { id: string; players: string[] },
  winner: "A" | "B" | "tie",
): Promise<void> {
  await s.send("start", { tossWinnerId: a.id, tossDecision: "bat", playingXi: { [a.id]: a.players.slice(0, 3), [b.id]: b.players.slice(0, 3) } });
  await s.send("crease", { strikerId: a.players[0], nonStrikerId: a.players[1], bowlerId: b.players[0] });
  for (let i = 0; i < 6; i++) await s.send("ball", runs(1));
  await s.send("startInnings", {});
  await s.send("crease", { strikerId: b.players[0], nonStrikerId: b.players[1], bowlerId: a.players[0] });
  if (winner === "B") {
    await s.send("ball", runs(6));
    await s.send("ball", runs(6));
  } else if (winner === "tie") {
    for (let i = 0; i < 6; i++) await s.send("ball", runs(1));
  } else {
    for (let i = 0; i < 6; i++) await s.send("ball", runs(0));
  }
}
