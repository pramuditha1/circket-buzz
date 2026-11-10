import { Hand } from "lucide-react";
import type { ReactNode, SVGProps } from "react";
import type { PlayerRole } from "@/domain/types";

/** Custom cricket icons drawn in the same style as lucide (24px grid, 2px rounded strokes). */
type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function IconBase({ size = 24, strokeWidth = 2, children, ...props }: IconProps & { children: ReactNode }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

const BAT = (
  <>
    <rect x="10.9" y="1.6" width="2.2" height="6.4" rx="1" />
    <path d="M9 8h6v11.2A2.8 2.8 0 0 1 12.2 22h-.4A2.8 2.8 0 0 1 9 19.2Z" />
  </>
);

export function BatIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <g transform="rotate(45 12 12)">{BAT}</g>
    </IconBase>
  );
}

export function BallIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="12" cy="12" r="9" fill="currentColor" fillOpacity={0.14} />
      <path d="M10.6 3.1c-1.5 2.7-2.2 5.7-2.2 8.9s.7 6.2 2.2 8.9" />
      <path d="M14.4 3.4c-1.4 2.6-2.1 5.5-2.1 8.6s.7 6 2.1 8.6" />
    </IconBase>
  );
}

export function StumpsIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M6.5 8v13M12 8v13M17.5 8v13" />
      <path d="M5.5 5h5M13.5 5h5" />
    </IconBase>
  );
}

export function AllRounderIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <g transform="translate(13.2 12.4) scale(0.78) rotate(45) translate(-12 -12)">{BAT}</g>
      <circle cx="6.5" cy="6.5" r="3.5" />
    </IconBase>
  );
}

export function GlovesIcon({ size = 24, ...props }: IconProps) {
  return <Hand size={size} aria-hidden="true" {...(props as object)} />;
}

export const ROLE_META: Record<PlayerRole, { label: string; short: string; Icon: (p: IconProps) => ReactNode }> = {
  batter: { label: "Batter", short: "BAT", Icon: BatIcon },
  bowler: { label: "Bowler", short: "BOWL", Icon: BallIcon },
  allrounder: { label: "All-rounder", short: "AR", Icon: AllRounderIcon },
  keeper: { label: "Keeper", short: "WK", Icon: GlovesIcon },
};

export function RoleIcon({ role, ...props }: IconProps & { role: PlayerRole }) {
  const { Icon } = ROLE_META[role];
  return <Icon {...props} />;
}
