import { TeamBadge } from "@/components/team-badge";
import type { PublicTeamRef } from "@/contracts/public";
import { cn } from "@/lib/utils";

const SIZES = {
  xs: { box: "size-7 rounded-lg", badge: "xs" },
  sm: { box: "size-10 rounded-xl", badge: "sm" },
  md: { box: "size-14 rounded-2xl", badge: "md" },
  lg: { box: "size-20 rounded-3xl", badge: "lg" },
  xl: { box: "size-28 rounded-[2rem]", badge: "xl" },
} as const;

type LogoTeam = Pick<PublicTeamRef, "name" | "colour" | "icon" | "logoUrl">;

/** Team logo image; falls back to the colour + icon badge, or a dashed "?" while unknown. */
export function TeamLogo({
  team,
  size = "sm",
  className,
  decorative = true,
}: {
  team: LogoTeam | null | undefined;
  size?: keyof typeof SIZES;
  className?: string;
  /** Set false when the name is not shown next to the logo. */
  decorative?: boolean;
}) {
  const s = SIZES[size];
  if (!team) {
    return (
      <span
        aria-hidden
        className={cn(
          "inline-grid shrink-0 place-items-center border-2 border-dashed border-border text-xs font-semibold text-muted-foreground",
          s.box,
          className,
        )}
      >
        ?
      </span>
    );
  }
  if (team.logoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- small static webp, no optimiser needed
      <img
        src={team.logoUrl}
        alt={decorative ? "" : team.name}
        aria-hidden={decorative || undefined}
        loading="lazy"
        decoding="async"
        className={cn("shrink-0 bg-surface-muted object-cover shadow-sm ring-1 ring-black/10", s.box, className)}
      />
    );
  }
  return <TeamBadge colour={team.colour} icon={team.icon} size={s.badge} className={className} label={decorative ? undefined : team.name} />;
}
