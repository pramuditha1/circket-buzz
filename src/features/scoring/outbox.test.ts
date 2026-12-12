import { describe, expect, it, vi } from "vitest";
import type { EventsRequest, ScorerMatch } from "@/contracts/scoring";
import { defaultMatchRules } from "@/domain/defaults";
import { applyEvent, createMatchState, type MatchState, type ScoringEvent } from "@/domain/match-engine";
import { NO_EXTRAS } from "@/domain/types";
import { createOutbox, storageKey } from "./outbox";

const A = ["a1", "a2", "a3"];
const B = ["b1", "b2", "b3"];

function memStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    map: m,
  };
}

let n = 0;
function ev<T extends ScoringEvent["type"]>(state: MatchState, type: T, payload: Extract<ScoringEvent, { type: T }>["payload"]): ScoringEvent {
  return { id: `x${++n}`, seq: state.version, type, at: new Date(0).toISOString(), payload } as ScoringEvent;
}

/** A live match at the crease: a1 on strike, a2 other end, b1 bowling. */
function liveMatch(): ScorerMatch {
  let s = createMatchState({
    rules: defaultMatchRules(6, 3),
    sideA: { source: { kind: "team", teamId: "A" }, teamId: "A", name: "Kings" },
    sideB: { source: { kind: "team", teamId: "B" }, teamId: "B", name: "Legends" },
  });
  s = applyEvent(s, ev(s, "start", { tossWinnerId: "A", tossDecision: "bat", playingXi: { A, B } }));
  s = applyEvent(s, ev(s, "crease", { strikerId: "a1", nonStrikerId: "a2", bowlerId: "b1" }));
  return {
    ...s,
    id: "m1",
    isKnockout: false,
    canDecideTie: false,
    tournament: null,
    matchNo: 1,
    stage: "Group A",
    groupName: "A",
    venue: null,
    scheduledAt: null,
    squads: { A: A.map((id) => ({ id, name: id })), B: B.map((id) => ({ id, name: id })) },
    lastScorer: null,
    updatedAt: new Date(0).toISOString(),
  };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const ball = (batRuns: number) => ({ batRuns, extras: NO_EXTRAS });

function serverFetch(handler: (req: EventsRequest) => Response | Promise<Response>) {
  return vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => handler(JSON.parse(String(init?.body)) as EventsRequest));
}

describe("outbox", () => {
  it("updates the view before the network, then saves in order", async () => {
    const m = liveMatch();
    let resolve!: (r: Response) => void;
    const fetch = serverFetch((req) => {
      expect(req.baseVersion).toBe(m.version);
      expect(req.events.map((e) => e.seq)).toEqual([m.version]);
      return new Promise<Response>((r) => (resolve = r));
    });
    const box = createOutbox("m1", m, { fetch, storage: memStorage() });
    expect(box.enqueue("ball", ball(4))).toEqual({ ok: true });
    const snap = box.getSnapshot();
    expect(snap.live.current?.summary.runs).toBe(4);
    expect(snap.status).toBe("saving");
    expect(snap.pendingCount).toBe(1);
    resolve(json({ ok: true, version: m.version + 1, applied: [fetch.mock.calls.length ? "x" : ""] }));
    await box.flush();
    await new Promise((r) => setTimeout(r, 0));
    expect(box.getSnapshot().status).toBe("saved");
    expect(box.getSnapshot().pendingCount).toBe(0);
    expect(box.getSnapshot().view.version).toBe(m.version + 1);
  });

  it("refuses an invalid event locally and queues nothing", () => {
    const fetch = vi.fn();
    const box = createOutbox("m1", liveMatch(), { fetch, storage: memStorage() });
    const r = box.enqueue("startInnings", {});
    expect(r.ok).toBe(false);
    expect(box.getSnapshot().pendingCount).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps balls through failures, persists them, and retries with backoff", async () => {
    const m = liveMatch();
    const storage = memStorage();
    let calls = 0;
    const fetch = serverFetch((req) => {
      calls += 1;
      if (calls < 3) throw new TypeError("network down");
      return json({ ok: true, version: req.baseVersion + req.events.length, applied: req.events.map((e) => e.id) });
    });
    const box = createOutbox("m1", m, { fetch, storage, retryDelays: [5], random: () => 0.5 });
    box.enqueue("ball", ball(1));
    box.enqueue("ball", ball(2));
    await box.flush();
    expect(storage.map.has(storageKey("m1"))).toBe(true);
    // A reload while offline restores the unsent balls.
    const again = createOutbox("m1", m, { fetch: vi.fn(), storage });
    expect(again.getSnapshot().pendingCount).toBe(2);
    expect(again.getSnapshot().live.current?.summary.runs).toBe(3);

    await new Promise((r) => setTimeout(r, 60));
    await box.flush();
    expect(box.getSnapshot().status).toBe("saved");
    expect(box.getSnapshot().view.version).toBe(m.version + 2);
    expect(storage.map.has(storageKey("m1"))).toBe(false);
  });

  it("with deferHydration, renders the server state first and loads stored balls on start()", async () => {
    const m = liveMatch();
    const storage = memStorage();
    const offline = serverFetch(() => {
      throw new TypeError("offline");
    });
    const first = createOutbox("m1", m, { fetch: offline, storage, retryDelays: [60_000] });
    first.enqueue("ball", ball(4));
    first.enqueue("ball", ball(6));
    await first.flush();
    first.dispose();

    const fetch = serverFetch((req) => json({ ok: true, version: req.baseVersion + req.events.length, applied: req.events.map((e) => e.id) }));
    const box = createOutbox("m1", m, { fetch, storage, deferHydration: true });
    // Same as the server render: no phone-only balls yet, and nothing written over the stored copy.
    expect(box.getSnapshot().pendingCount).toBe(0);
    expect(box.getSnapshot().live.current?.summary.runs).toBe(0);
    expect(storage.map.has(storageKey("m1"))).toBe(true);
    box.start();
    expect(box.getSnapshot().pendingCount).toBe(2);
    expect(box.getSnapshot().live.current?.summary.runs).toBe(10);
    await box.flush();
    box.dispose();
    expect(box.getSnapshot().status).toBe("saved");
    expect(box.getSnapshot().view.version).toBe(m.version + 2);
  });

  it("shows a conflict on 409 and drops pending only when the scorer accepts", async () => {
    const m = liveMatch();
    const server = { ...m, version: m.version + 5 };
    const fetch = serverFetch(() => json({ ok: false, code: "conflict", error: "Scored on another phone", version: server.version, match: server }, 409));
    const box = createOutbox("m1", m, { fetch, storage: memStorage() });
    box.enqueue("ball", ball(4));
    await box.flush();
    const s = box.getSnapshot();
    expect(s.status).toBe("conflict");
    expect(s.conflict?.discarded).toEqual(["4"]);
    expect(box.enqueue("ball", ball(1)).ok).toBe(false);
    box.acceptServerState();
    expect(box.getSnapshot().status).toBe("saved");
    expect(box.getSnapshot().pendingCount).toBe(0);
    expect(box.getSnapshot().view.version).toBe(server.version);
  });

  it("drops the refused event and what follows on 422, and reports the error", async () => {
    const m = liveMatch();
    const onError = vi.fn();
    const fetch = serverFetch((req) =>
      json({ ok: false, code: "invalid", error: "That bowler can't bowl now", rejectedEventId: req.events[0].id, applied: [], version: m.version, match: m }, 422),
    );
    const box = createOutbox("m1", m, { fetch, storage: memStorage(), onError });
    box.enqueue("ball", ball(6));
    box.enqueue("ball", ball(1));
    await box.flush();
    expect(onError).toHaveBeenCalledWith("That bowler can't bowl now");
    expect(box.getSnapshot().pendingCount).toBe(0);
    expect(box.getSnapshot().view.version).toBe(m.version);
    expect(box.getSnapshot().error).toBe("That bowler can't bowl now");
  });

  it("asks to log in on 401 and keeps the balls", async () => {
    const fetch = serverFetch(() => json({ ok: false, code: "unauthorized", error: "Log in" }, 401));
    const box = createOutbox("m1", liveMatch(), { fetch, storage: memStorage() });
    box.enqueue("ball", ball(2));
    await box.flush();
    expect(box.getSnapshot().status).toBe("auth");
    expect(box.getSnapshot().pendingCount).toBe(1);
  });

  it("treats a duplicate (lost response) as saved without double counting", async () => {
    const m = liveMatch();
    const fetch = serverFetch((req) => json({ ok: true, version: req.baseVersion + 1, applied: [], duplicate: true }));
    const box = createOutbox("m1", m, { fetch, storage: memStorage() });
    box.enqueue("ball", ball(4));
    await box.flush();
    expect(box.getSnapshot().status).toBe("saved");
    expect(box.getSnapshot().live.current?.summary.runs).toBe(4);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
