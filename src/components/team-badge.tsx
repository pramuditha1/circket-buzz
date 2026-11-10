import { TEAM_ICONS } from "@/components/team-icons";
import type { TeamIconKey } from "@/lib/team-icon-keys";
import { teamColour } from "@/lib/palette";
import { cn } from "@/lib/utils";

const SIZES = {
  xs: { box: "size-7 rounded-lg", icon: "size-4" },
  sm: { box: "size-10 rounded-xl", icon: "size-5" },
  md: { box: "size-14 rounded-2xl", icon: "size-7" },
  lg: { box: "size-20 rounded-3xl", icon: "size-10" },
  xl: { box: "size-28 rounded-[2rem]", icon: "size-14" },
} as const;

/** Team crest: colour + icon, with a subtle glossy gradient. */
export function TeamBadge({
  colour,
  icon,
  size = "md",
  className,
  label,
}: {
  colour: string;
  icon: string;
  size?: keyof typeof SIZES;
  className?: string;
  /** Accessible name. Omit when the team name is shown next to the badge. */
  label?: string;
}) {
  const c = teamColour(colour);
  const { Icon } = TEAM_ICONS[icon as TeamIconKey] ?? TEAM_ICONS.shield;
  const s = SIZES[size];
  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn(
        "relative inline-grid shrink-0 place-items-center overflow-hidden shadow-sm ring-1 ring-black/10",
        s.box,
        className,
      )}
      style={{ backgroundColor: c.bg, color: c.fg }}
    >
      <span className="absolute inset-0 bg-gradient-to-br from-white/25 via-transparent to-black/15" />
      <Icon className={cn("relative", s.icon)} strokeWidth={2.2} />
    </span>
  );
}
