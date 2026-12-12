/**
 * Date/time helpers for admin screens. The club plays in Sri Lanka (UTC+05:30, no daylight
 * saving), so times are always shown in that zone: the server (UTC on Vercel) and the phone
 * then render the same text.
 */
export const CLUB_TZ = "Asia/Colombo";
const OFFSET_MS = 5.5 * 60 * 60 * 1000;

function parts(iso: string) {
  const d = new Date(iso);
  return {
    day: d.toLocaleDateString("en-GB", { timeZone: CLUB_TZ, weekday: "short", day: "numeric", month: "short" }),
    time: d.toLocaleTimeString("en-GB", { timeZone: CLUB_TZ, hour: "2-digit", minute: "2-digit" }),
    ymd: d.toLocaleDateString("en-CA", { timeZone: CLUB_TZ }),
  };
}

/** "Today 10:30", "Tomorrow 09:00" or "Sun 14 Dec 09:00". */
export function formatWhen(iso: string, now = new Date()): string {
  const p = parts(iso);
  const today = now.toLocaleDateString("en-CA", { timeZone: CLUB_TZ });
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000).toLocaleDateString("en-CA", { timeZone: CLUB_TZ });
  if (p.ymd === today) return `Today ${p.time}`;
  if (p.ymd === tomorrow) return `Tomorrow ${p.time}`;
  return `${p.day} ${p.time}`;
}

/** "Sun 19 Dec" */
export function formatDay(iso: string): string {
  return parts(iso).day;
}

/** ISO → value for <input type="datetime-local"> (club time). */
export function isoToLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  return new Date(t + OFFSET_MS).toISOString().slice(0, 16);
}

/** <input type="datetime-local"> value (club time) → ISO, or null when empty. */
export function localInputToIso(value: string): string | null {
  if (!value) return null;
  const t = Date.parse(`${value.length === 16 ? `${value}:00` : value}+05:30`);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "just now", "5 minutes ago", "3 days ago". */
export function timeAgo(iso: string, now = Date.now()): string {
  const diffSec = Math.round((new Date(iso).getTime() - now) / 1000);
  if (Math.abs(diffSec) < 45) return "just now";
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31536000],
    ["month", 2592000],
    ["week", 604800],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];
  for (const [unit, sec] of units) {
    if (Math.abs(diffSec) >= sec) return rtf.format(Math.round(diffSec / sec), unit);
  }
  return "just now";
}
