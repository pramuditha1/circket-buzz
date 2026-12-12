import { cn } from "@/lib/utils";

/** Friendly chip text for a ballLabel(): "wd" → "Wd", "nb4" → "Nb4", "2lb" → "2Lb". */
export function chipText(label: string): string {
  return label.replace("wd", "Wd").replace("nb", "Nb").replace("lb", "Lb").replace(/(\d)b\b/, "$1B").replace(/^b$/, "B");
}

function chipClass(label: string): string {
  if (/W$/.test(label)) return "bg-accent text-white dark:text-black";
  if (label === "4" || /nb4$/.test(label)) return "bg-emerald-600 text-white";
  if (label === "6" || /nb6$/.test(label)) return "bg-amber-400 text-amber-950";
  if (/wd|nb|lb|b|p/.test(label)) return "bg-warning-soft text-warning-soft-foreground";
  if (label === "0") return "bg-surface-muted text-muted-foreground";
  return "bg-surface text-foreground ring-1 ring-border";
}

/** One over as round chips: 1 · 4 · Wd · 0 · W. */
export function BallChips({ labels, size = "md", empty, className }: { labels: string[]; size?: "sm" | "md"; empty?: string; className?: string }) {
  if (labels.length === 0) return empty ? <p className={cn("text-sm text-muted-foreground", className)}>{empty}</p> : null;
  return (
    <ol className={cn("flex flex-wrap gap-1.5", className)} aria-label="Balls">
      {labels.map((l, i) => (
        <li
          key={i}
          className={cn(
            "grid place-items-center rounded-full font-bold tabular-nums",
            size === "md" ? "h-9 min-w-9 px-2 text-sm" : "h-7 min-w-7 px-1.5 text-xs",
            chipClass(l),
          )}
        >
          {chipText(l)}
        </li>
      ))}
    </ol>
  );
}
