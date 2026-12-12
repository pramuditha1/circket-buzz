"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Poll a public JSON route while the page is visible (docs/v2/03-ARCHITECTURE.md §5.4).
 *
 * - `setTimeout` chain; delay = `data.pollMs ?? intervalMs ?? 3000`.
 * - Paused while the tab is hidden or the device is offline; fetches immediately when the tab
 *   becomes visible again or the device comes back online.
 * - Plain `fetch(url)` (no cache option, no cache-busting query) so the CDN can serve it.
 * - Version short-circuit: an unchanged `version` does not update state (no re-render).
 * - Errors back off (×2, max 30 s); after 2 failures in a row `status` is "reconnecting".
 */
export type PollStatus = "live" | "reconnecting" | "paused";

export function usePoll<T extends { version: number | string; pollMs?: number }>(
  url: string,
  opts: { initial: T; intervalMs?: number; enabled?: boolean },
): { data: T; status: PollStatus; lastOkAt: number } {
  const { initial, intervalMs, enabled = true } = opts;
  const [data, setData] = useState<T>(initial);
  const [status, setStatus] = useState<PollStatus>("live");
  const [lastOkAt, setLastOkAt] = useState<number>(() => Date.now());

  const versionRef = useRef<T["version"]>(initial.version);
  const pollMsRef = useRef<number | undefined>(initial.pollMs);

  // A new server render (e.g. navigation to another match) resets the data.
  const [prevInitial, setPrevInitial] = useState(initial);
  if (prevInitial !== initial && prevInitial.version !== initial.version) {
    setPrevInitial(initial);
    setData(initial);
  }

  useEffect(() => {
    versionRef.current = data.version;
    pollMsRef.current = data.pollMs;
  }, [data]);

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let ctrl: AbortController | null = null;
    let failures = 0;
    let backoff = 0;
    let stopped = false;

    const baseDelay = () => pollMsRef.current ?? intervalMs ?? 3000;
    const canRun = () =>
      typeof document !== "undefined" &&
      document.visibilityState !== "hidden" &&
      (typeof navigator === "undefined" || navigator.onLine !== false);

    const schedule = (ms: number) => {
      if (timer) clearTimeout(timer);
      if (stopped) return;
      timer = setTimeout(tick, ms);
    };

    async function tick() {
      timer = null;
      if (stopped) return;
      if (!canRun()) {
        setStatus("paused");
        return; // resumed by visibilitychange / online
      }
      ctrl?.abort();
      ctrl = new AbortController();
      try {
        const res = await fetch(url, { signal: ctrl.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as T;
        if (stopped) return;
        failures = 0;
        backoff = 0;
        setStatus("live");
        setLastOkAt(Date.now());
        if (json && json.version !== versionRef.current) {
          versionRef.current = json.version;
          pollMsRef.current = json.pollMs;
          setData(json);
        }
        schedule(baseDelay());
      } catch (e) {
        if (stopped || (e instanceof DOMException && e.name === "AbortError")) return;
        failures += 1;
        backoff = Math.min(30_000, (backoff || baseDelay()) * 2);
        if (failures >= 2) setStatus("reconnecting");
        schedule(backoff);
      }
    }

    const wake = () => {
      if (!canRun()) {
        if (timer) clearTimeout(timer);
        timer = null;
        setStatus("paused");
        return;
      }
      schedule(0);
    };

    schedule(baseDelay());
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    window.addEventListener("offline", wake);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      ctrl?.abort();
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      window.removeEventListener("offline", wake);
    };
  }, [url, intervalMs, enabled]);

  return { data, status, lastOkAt };
}
