import { Crown } from "lucide-react";
import { GlovesIcon } from "@/components/cricket-icons";
import { initials } from "@/domain/defaults";
import { avatarColour } from "@/lib/palette";
import { cn } from "@/lib/utils";

const SIZES = {
  sm: "size-9 text-xs",
  md: "size-12 text-sm",
  lg: "size-16 text-lg",
  xl: "size-24 text-2xl",
} as const;

export function PlayerAvatar({
  id,
  name,
  size = "md",
  captain,
  keeper,
  className,
}: {
  id: string;
  name: string;
  size?: keyof typeof SIZES;
  captain?: boolean;
  keeper?: boolean;
  className?: string;
}) {
  const c = avatarColour(id);
  return (
    <span className={cn("relative inline-flex shrink-0", className)} aria-hidden>
      <span
        className={cn("grid place-items-center rounded-full font-bold tracking-wide ring-2 ring-surface", SIZES[size])}
        style={{ backgroundColor: c.bg, color: c.fg }}
      >
        {initials(name)}
      </span>
      {captain && (
        <span
          className="absolute -top-1 -right-1 grid size-5 place-items-center rounded-full bg-amber-400 text-amber-950 ring-2 ring-surface"
          title="Captain"
        >
          <Crown className="size-3" strokeWidth={2.5} />
        </span>
      )}
      {keeper && (
        <span
          className="absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full bg-sky-500 text-white ring-2 ring-surface"
          title="Wicket-keeper"
        >
          <GlovesIcon size={12} strokeWidth={2.5} />
        </span>
      )}
    </span>
  );
}
