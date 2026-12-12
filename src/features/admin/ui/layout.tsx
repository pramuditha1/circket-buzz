import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Page title with an optional "‹ Back" link above it and a small action on the right. */
export function AdminHeader({
  title,
  subtitle,
  back,
  action,
  leading,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  back?: { href: string; label: string };
  action?: ReactNode;
  leading?: ReactNode;
}) {
  return (
    <header className="mb-5">
      {back && (
        <Link
          href={back.href}
          className="-ml-2 mb-1 inline-flex h-12 items-center gap-1 rounded-xl px-2 text-[15px] font-medium text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="size-5" />
          {back.label}
        </Link>
      )}
      <div className="flex items-center gap-3">
        {leading}
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl leading-tight font-bold tracking-tight break-words">{title}</h1>
          {subtitle && <p className="mt-0.5 text-[15px] text-muted-foreground">{subtitle}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
    </header>
  );
}

/** Section heading inside a page. */
export function SectionTitle({ children, action, className }: { children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("mt-7 mb-2.5 flex min-h-10 items-center gap-2", className)}>
      <h2 className="min-w-0 flex-1 text-sm font-bold tracking-wide text-muted-foreground uppercase">{children}</h2>
      {action}
    </div>
  );
}

/**
 * Keeps the screen's one primary button in thumb reach: sticks above the mobile bottom tabs
 * while scrolling, and sits at the end of the page on larger screens.
 */
export function StickyAction({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+4.75rem)] z-20 mt-6 md:bottom-4">
      <div className="rounded-[1.25rem] bg-background/80 p-1 backdrop-blur [&>*]:w-full">{children}</div>
    </div>
  );
}

/** A tappable list row that links somewhere (≥ 64 px tall). */
export function RowLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <Link
      href={href}
      className={cn(
        "flex min-h-16 items-center gap-3 rounded-2xl border border-border bg-surface px-3 py-2.5 shadow-card transition hover:bg-surface-muted active:scale-[0.99]",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">{children}</div>
      <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
    </Link>
  );
}

/** Plain list container with consistent gaps. */
export function List({ className, ...props }: ComponentProps<"ul">) {
  return <ul className={cn("flex flex-col gap-2", className)} {...props} />;
}

/** Amber notice box (warnings that need attention but are not errors). */
export function Notice({
  tone = "warning",
  icon,
  children,
  className,
}: {
  tone?: "warning" | "info" | "danger";
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn(
        "flex gap-3 rounded-2xl p-3.5 text-[15px] [&_svg]:mt-0.5 [&_svg]:size-5 [&_svg]:shrink-0",
        tone === "warning" && "bg-warning-soft text-warning-soft-foreground",
        tone === "info" && "bg-primary-soft text-primary-soft-foreground",
        tone === "danger" && "bg-accent-soft text-accent-soft-foreground",
        className,
      )}
    >
      {icon}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
