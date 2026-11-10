import type { ReactNode } from "react";
import { EmptyState, PageHeader } from "@/components/ui/misc";

/** Placeholder for features scheduled in a later phase (see docs/04-DEVELOPMENT-PLAN.md). */
export function ComingSoon({
  icon,
  title,
  subtitle,
  heading,
  children,
}: {
  icon: ReactNode;
  title: string;
  subtitle: string;
  heading: string;
  children: ReactNode;
}) {
  return (
    <>
      <PageHeader icon={icon} title={title} subtitle={subtitle} />
      <EmptyState icon={icon} title={heading} description={children} />
    </>
  );
}
