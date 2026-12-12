"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { EventsRequest, EventsResponse, ScorerMatch } from "@/contracts/scoring";
import { applyEvent, applyEvents, liveView, ScoringError, type LiveView, type MatchState, type ScoringEvent } from "@/domain/match-engine";
import { ballLabel } from "@/domain/scoring";
import { newClientId } from "@/lib/ids";

/**
 * Scorer outbox (docs/v2/03-ARCHITECTURE.md §6.5).
 *
 * Every tap becomes a ScoringEvent that is applied locally first (the screen updates before any
 * network call), persisted in localStorage, then sent in order, one request at a time. Event ids
 * make retries idempotent; `seq` (the version an event was built on) lets the server refuse
 * events built on a stale state (409 → "Scored on another phone").
 */

export type SyncStatus = "saved" | "saving" | "offline" | "conflict" | "auth";

export interface OutboxSnapshot {
  /** confirmed + pending → what the scorer sees. */
  view: ScorerMatch;
  live: LiveView;
  status: SyncStatus;
  pendingCount: number;
  /** Last refusal / problem, in plain words (cleared on the next successful save). */
  error: string | null;
  conflict: { serverMatch: ScorerMatch; discarded: string[] } | null;
  /** When the oldest unsent event was created (ms), for "don't close this page" after 2 min. */
  pendingSince: number | null;
}

type Payload<T extends ScoringEvent["type"]> = Extract<ScoringEvent, { type: T }>["payload"];

export interface Outbox {
  getSnapshot(): OutboxSnapshot;
  subscribe(fn: () => void): () => void;
  enqueue<T extends ScoringEvent["type"]>(type: T, payload: Payload<T>): { ok: true } | { ok: false; error: string };
  flush(opts?: { keepalive?: boolean }): Promise<void>;
  /** Conflict / refusal → drop pending, confirmed = the server's match. */
  acceptServerState(): void;
  /** Fetch the server state again (after a refusal). */
  resync(): Promise<void>;
  /** Attach window listeners (online, visibility, pagehide) and send anything stored. Idempotent. */
  start(): void;
  /** Detach listeners and timers (state is kept; start() may be called again). */
  dispose(): void;
  /** Where refusals (422) are reported, e.g. a toast. */
  setOnError(fn: ((message: string) => void) | undefined): void;
}

export interface OutboxDeps {
  fetch?: typeof fetch;
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
  now?: () => Date;
  /** Called when the server refuses an event (422) or something needs the scorer's attention. */
  onError?: (message: string) => void;
  /** Retry delays (ms) after failures; the last one repeats. */
  retryDelays?: number[];
  random?: () => number;
  /**
   * Read the stored copy in start() instead of right away. The React hook uses this so the
   * server render and the first client render match (no hydration error); the phone's unsent
   * balls appear one frame later.
   */
  deferHydration?: boolean;
}

const RETRY = [1000, 2000, 4000, 8000, 15000];
const BATCH = 20;

export function storageKey(matchId: string) {
  return `sr.outbox.v1.${matchId}`;
}

interface Stored {
  confirmed: ScorerMatch;
  pending: ScoringEvent[];
}

function merge(base: ScorerMatch, state: MatchState): ScorerMatch {
  // applyEvent keeps unknown keys, but be explicit: the scorer extras (squads, ids…) come from base.
  return { ...base, ...state, playerNames: { ...base.playerNames, ...state.playerNames } };
}

function eventLabel(ev: ScoringEvent): string {
  if (ev.type !== "ball") return ev.type;
  const p = ev.payload;
  return ballLabel({ seq: 0, strikerId: "s", nonStrikerId: "n", bowlerId: "b", batRuns: p.batRuns, extras: p.extras, wicket: p.wicket ?? null });
}

export function createOutbox(matchId: string, initial: ScorerMatch, deps: OutboxDeps = {}): Outbox {
  const doFetch = deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const storage = deps.storage === undefined ? (typeof window !== "undefined" ? safeLocalStorage() : null) : deps.storage;
  const now = deps.now ?? (() => new Date());
  const delays = deps.retryDelays ?? RETRY;
  const random = deps.random ?? Math.random;
  const key = storageKey(matchId);
  let onError = deps.onError;

  let confirmed: ScorerMatch = initial;
  let pending: ScoringEvent[] = [];
  let pendingSince: number | null = null;
  let status: SyncStatus = "saved";
  let hydrated = false;
  let error: string | null = null;
  let conflict: OutboxSnapshot["conflict"] = null;
  let inflight: Promise<void> | null = null;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let started = false;
  const listeners = new Set<() => void>();
  if (!deps.deferHydration) hydrate();
  let snapshot = compute();

  /**
   * The stored copy wins when it still has unsent events: the server skips any it already has
   * (by id) and answers 409 if someone else scored meanwhile, so nothing is lost or doubled.
   */
  function hydrate() {
    if (hydrated) return;
    hydrated = true;
    const stored = read();
    if (stored && stored.pending.length > 0 && stored.confirmed.id === initial.id) {
      confirmed = { ...initial, ...stored.confirmed, squads: initial.squads };
      pending = stored.pending;
      pendingSince = Date.parse(stored.pending[0].at) || now().getTime();
      status = "saving";
    }
  }

  function read(): Stored | null {
    if (!storage) return null;
    try {
      const raw = storage.getItem(key);
      if (!raw) return null;
      const v = JSON.parse(raw) as Stored;
      return v && v.confirmed && Array.isArray(v.pending) ? v : null;
    } catch {
      return null;
    }
  }

  function persist() {
    // Never overwrite the stored copy before it has been read.
    if (!storage || !hydrated) return;
    try {
      if (pending.length === 0) storage.removeItem(key);
      else storage.setItem(key, JSON.stringify({ confirmed, pending } satisfies Stored));
    } catch {
      /* storage full or blocked: keep going in memory */
    }
  }

  function compute(): OutboxSnapshot {
    let view = confirmed;
    if (pending.length) {
      const r = applyEvents(confirmed, pending);
      view = merge(confirmed, r.state);
    }
    return {
      view,
      live: liveView(view),
      status,
      pendingCount: pending.length,
      error,
      conflict,
      pendingSince: pending.length ? pendingSince : null,
    };
  }

  function emit() {
    snapshot = compute();
    for (const fn of listeners) fn();
  }

  function clearTimer() {
    if (timer) clearTimeout(timer);
    timer = null;
  }

  function scheduleRetry() {
    clearTimer();
    const base = delays[Math.min(failures - 1, delays.length - 1)] ?? 15000;
    const jitter = base * (0.8 + random() * 0.4);
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, jitter);
  }

  function online(): boolean {
    return typeof navigator === "undefined" || navigator.onLine !== false;
  }

  async function sendOnce(keepalive: boolean): Promise<"again" | "stop"> {
    if (pending.length === 0 || status === "conflict") return "stop";
    const batch = pending.slice(0, BATCH);
    const body: EventsRequest = { baseVersion: batch[0].seq, events: batch };
    const text = JSON.stringify(body);
    let res: Response;
    try {
      res = await doFetch(`/api/admin/match/${encodeURIComponent(matchId)}/events`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: text,
        credentials: "same-origin",
        keepalive: keepalive && text.length < 60_000,
      });
    } catch {
      return networkFailure();
    }
    let json: EventsResponse | null = null;
    try {
      json = (await res.json()) as EventsResponse;
    } catch {
      json = null;
    }

    if (res.ok && json && json.ok) {
      // Every event of the batch is now on the server (applied now, or earlier: duplicates).
      const ids = new Set(batch.map((e) => e.id));
      pending = pending.filter((e) => !ids.has(e.id));
      const r = applyEvents(confirmed, batch);
      confirmed = merge(confirmed, r.state);
      failures = 0;
      error = null;
      pendingSince = pending.length ? Date.parse(pending[0].at) || now().getTime() : null;
      if (r.error || confirmed.version !== json.version) {
        persist();
        await resync();
        return pending.length ? "again" : "stop";
      }
      status = pending.length ? "saving" : "saved";
      persist();
      emit();
      return pending.length ? "again" : "stop";
    }

    if (res.status === 409 && json && !json.ok && json.code === "conflict") {
      status = "conflict";
      conflict = { serverMatch: json.match, discarded: pending.map(eventLabel) };
      error = null;
      persist();
      emit();
      return "stop";
    }

    if (res.status === 422 && json && !json.ok && json.code === "invalid") {
      // The rejected event and everything built on it are dropped; earlier ones were saved.
      confirmed = json.match;
      pending = [];
      pendingSince = null;
      failures = 0;
      status = "saved";
      error = json.error;
      persist();
      emit();
      onError?.(json.error);
      return "stop";
    }

    if (res.status === 401) {
      status = "auth";
      error = "Log in to save. Your balls are kept on this phone.";
      persist();
      emit();
      return "stop";
    }

    if (res.status === 404) {
      status = "offline";
      error = "This match was not found. It may have been deleted.";
      emit();
      failures += 1;
      scheduleRetry();
      return "stop";
    }

    return networkFailure(json && !json.ok ? json.error : null);
  }

  function networkFailure(message: string | null = null): "stop" {
    failures += 1;
    status = !online() || failures >= 2 ? "offline" : "saving";
    if (message) error = message;
    emit();
    scheduleRetry();
    return "stop";
  }

  function flush(opts: { keepalive?: boolean } = {}): Promise<void> {
    if (inflight) return inflight;
    if (pending.length === 0 || status === "conflict") return Promise.resolve();
    clearTimer();
    if (status === "saved" || status === "auth") status = "saving";
    emit();
    inflight = (async () => {
      try {
        // One request in flight at a time; loop while there is more to send.
        for (let i = 0; i < 50; i++) {
          const r = await sendOnce(!!opts.keepalive);
          if (r === "stop") break;
        }
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  }

  async function resync(): Promise<void> {
    try {
      const res = await doFetch(`/api/admin/match/${encodeURIComponent(matchId)}`, { cache: "no-store", credentials: "same-origin" });
      if (res.status === 401) {
        status = "auth";
        emit();
        return;
      }
      if (!res.ok) return;
      const server = (await res.json()) as ScorerMatch;
      confirmed = server;
      if (pending.length && pending[0].seq !== server.version) {
        // Our unsent events were built on another state: let the server decide (409 → conflict).
        status = "saving";
      } else {
        status = pending.length ? "saving" : "saved";
      }
      persist();
      emit();
    } catch {
      /* stay as we are; the next flush retries */
    }
  }

  const onOnline = () => {
    failures = 0;
    void flush();
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") void flush();
  };
  const onPageHide = () => {
    persist();
    void flush({ keepalive: true });
  };

  return {
    getSnapshot: () => snapshot,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    enqueue(type, payload) {
      if (!hydrated) {
        hydrate();
        snapshot = compute();
      }
      if (status === "conflict") return { ok: false, error: "Someone else scored this match. Tap “Use the latest score” first." };
      const view = snapshot.view;
      const ev = { id: newClientId(), seq: view.version, type, at: now().toISOString(), payload } as ScoringEvent;
      try {
        applyEvent(view, ev);
      } catch (e) {
        if (e instanceof ScoringError) return { ok: false, error: e.message };
        throw e;
      }
      if (pending.length === 0) pendingSince = now().getTime();
      pending = [...pending, ev];
      failures = 0;
      error = null;
      if (status === "saved") status = "saving";
      persist();
      emit();
      void flush();
      return { ok: true };
    },
    flush,
    acceptServerState() {
      if (conflict) confirmed = conflict.serverMatch;
      pending = [];
      pendingSince = null;
      conflict = null;
      error = null;
      failures = 0;
      status = "saved";
      clearTimer();
      persist();
      emit();
    },
    resync,
    start() {
      if (started) return;
      started = true;
      if (!hydrated) {
        hydrate();
        emit();
      }
      if (typeof window !== "undefined") {
        window.addEventListener("online", onOnline);
        window.addEventListener("pagehide", onPageHide);
        document.addEventListener("visibilitychange", onVisible);
      }
      if (pending.length) void flush();
    },
    setOnError(fn) {
      onError = fn;
    },
    dispose() {
      started = false;
      clearTimer();
      if (typeof window !== "undefined") {
        window.removeEventListener("online", onOnline);
        window.removeEventListener("pagehide", onPageHide);
        document.removeEventListener("visibilitychange", onVisible);
      }
    },
  };
}

function safeLocalStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** React binding: one outbox per match, attached to the window while mounted. */
export function useOutbox(matchId: string, initial: ScorerMatch, onError?: (message: string) => void): [OutboxSnapshot, Outbox] {
  const [box] = useState(() => createOutbox(matchId, initial, { deferHydration: true }));
  useEffect(() => {
    box.setOnError(onError);
  }, [box, onError]);
  useEffect(() => {
    box.start();
    return () => box.dispose();
  }, [box]);
  const snap = useSyncExternalStore(box.subscribe, box.getSnapshot, box.getSnapshot);
  // Unsent balls: ask before leaving the page.
  useEffect(() => {
    if (snap.pendingCount === 0) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [snap.pendingCount]);
  return [snap, box];
}
