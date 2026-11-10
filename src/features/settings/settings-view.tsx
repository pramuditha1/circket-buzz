"use client";

import {
  Cloud,
  Combine,
  Database,
  Download,
  FileJson,
  HardDrive,
  Palette,
  RefreshCw,
  Settings,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ThemePicker } from "@/components/theme";
import { Button } from "@/components/ui/button";
import { Card, PageHeader, Pill } from "@/components/ui/misc";
import { Confirm } from "@/components/ui/modal";
import { settle } from "@/lib/act";
import { cn, formatDateTime, plural } from "@/lib/utils";
import { clearAllDataAction, previewBackupAction, restoreBackupAction } from "@/server/actions";
import type { databaseInfo } from "@/server/services/backup";

type Info = Awaited<ReturnType<typeof databaseInfo>> | null;

export function SettingsView({ info, error }: { info: Info; error?: string }) {
  return (
    <>
      <PageHeader icon={<Settings />} title="Settings" subtitle="Database, backups and appearance" />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <DatabaseCard info={info} error={error} />
        <BackupCard counts={info?.counts} />
        <RestoreCard />
        <MigrateCard />
        <Section icon={<Palette />} title="Appearance" description="Light is easiest to read outdoors.">
          <ThemePicker />
        </Section>
        <DangerZone />
      </div>
    </>
  );
}

function Section({
  icon,
  title,
  description,
  children,
  tone = "primary",
  aside,
}: {
  icon: ReactNode;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  tone?: "primary" | "warning" | "danger";
  aside?: ReactNode;
}) {
  return (
    <Card className="p-6">
      <div className="mb-5 flex gap-3">
        <div
          className={cn(
            "grid size-12 shrink-0 place-items-center rounded-2xl [&_svg]:size-6",
            tone === "primary" && "bg-primary-soft text-primary-soft-foreground",
            tone === "warning" && "bg-warning-soft text-warning-soft-foreground",
            tone === "danger" && "bg-accent-soft text-accent-soft-foreground",
          )}
        >
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold">{title}</h2>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        {aside}
      </div>
      {children}
    </Card>
  );
}

function DatabaseCard({ info, error }: { info: Info; error?: string }) {
  if (!info) {
    return (
      <Section icon={<Database />} tone="danger" title="Database" description="Can't reach PostgreSQL">
        <p className="text-sm text-accent-soft-foreground">{error ?? "Check DATABASE_URL in .env.local and that Postgres is running."}</p>
      </Section>
    );
  }
  const total = Object.values(info.counts).reduce((a, b) => a + b, 0);
  return (
    <Section
      icon={<Database />}
      title="Database"
      description={`PostgreSQL ${info.version} · ${info.host}/${info.database}`}
      aside={<Pill className={info.local ? "" : "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200"}>{info.local ? "Local" : "Cloud"}</Pill>}
    >
      <dl className="grid grid-cols-3 gap-2 text-center sm:grid-cols-5">
        {(["players", "teams", "tournaments", "matches", "balls"] as const).map((k) => (
          <div key={k} className="rounded-xl bg-surface-muted p-2">
            <dd className="text-lg font-bold tabular-nums">{info.counts[k]}</dd>
            <dt className="text-xs text-muted-foreground capitalize">{k}</dt>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-muted-foreground">
        {plural(total, "row")} across {Object.keys(info.counts).length} tables · {info.migrations} migration{info.migrations === 1 ? "" : "s"} applied
      </p>
    </Section>
  );
}

function BackupCard({ counts }: { counts?: Record<string, number> }) {
  return (
    <Section icon={<HardDrive />} title="Back up" description="Download everything as one JSON file.">
      <p className="text-sm text-muted-foreground">
        Includes teams, players, tournaments, fixtures and every ball scored.
        {counts && ` Right now: ${plural(counts.teams, "team")}, ${plural(counts.players, "player")}, ${plural(counts.matches, "match", "matches")}.`}
      </p>
      <Button className="mt-5 w-full sm:w-auto" size="lg" asChild>
        <a href="/api/backup" download>
          <Download className="size-5" /> Download backup
        </a>
      </Button>
    </Section>
  );
}

function RestoreCard() {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ name: string; text: string; exportedAt: string; counts: Record<string, number> } | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onFile(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    const r = await settle(previewBackupAction(text));
    if (r.ok) setPending({ name: file.name, text, ...r.data });
    if (fileRef.current) fileRef.current.value = "";
  }

  async function restore(mode: "replace" | "merge") {
    if (!pending) return;
    setBusy(true);
    const r = await settle(restoreBackupAction(pending.text, mode));
    setBusy(false);
    if (r.ok) {
      const w = r.data.written;
      toast.success(mode === "replace" ? "Backup restored" : "Backup merged", {
        description: `${plural(w.teams, "team")}, ${plural(w.players, "player")}, ${plural(w.matches, "match", "matches")} written`,
      });
      setPending(null);
      router.refresh();
    }
  }

  const c = pending?.counts;
  return (
    <Section icon={<Upload />} title="Restore" description="Load a Crease backup (also accepts files from the earlier browser-only version).">
      <input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => void onFile(e.target.files?.[0])} />
      {!pending ? (
        <Button variant="outline" size="lg" className="w-full sm:w-auto" onClick={() => fileRef.current?.click()}>
          <FileJson className="size-5" /> Choose backup file
        </Button>
      ) : (
        <div className="space-y-4">
          <div className="rounded-2xl bg-surface-muted p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-semibold">{pending.name}</p>
                <p className="text-sm text-muted-foreground">Saved {formatDateTime(pending.exportedAt)}</p>
              </div>
              <Button variant="ghost" size="icon-sm" aria-label="Cancel restore" onClick={() => setPending(null)}>
                <X className="size-5" />
              </Button>
            </div>
            {c && (
              <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                {(
                  [
                    ["Teams", c.teams],
                    ["Players", c.players],
                    ["Tournaments", c.tournaments],
                    ["Matches", c.matches],
                    ["Innings", c.innings],
                    ["Balls", c.balls],
                  ] as const
                ).map(([label, n]) => (
                  <div key={label} className="rounded-xl bg-surface p-2">
                    <dd className="text-lg font-bold tabular-nums">{n}</dd>
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                  </div>
                ))}
              </dl>
            )}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <ActionTile icon={<Combine />} title="Merge" text="Add what's new. Where both exist, the newer copy wins." onClick={() => restore("merge")} disabled={busy} />
            <ActionTile icon={<RefreshCw />} title="Replace all" text="Wipe the database and load the backup exactly." onClick={() => setConfirmReplace(true)} disabled={busy} danger />
          </div>
        </div>
      )}
      <Confirm
        open={confirmReplace}
        onOpenChange={setConfirmReplace}
        title="Replace all data?"
        description="Everything in the database is replaced by the backup. Download a backup first if you might need the current data."
        confirmLabel="Replace all"
        icon={<RefreshCw className="size-6" />}
        onConfirm={() => restore("replace")}
      />
    </Section>
  );
}

function MigrateCard() {
  return (
    <Section icon={<Cloud />} title="Move to a cloud database" description="Same schema and data, a different Postgres.">
      <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
        <li>
          Create a Postgres on Neon, Supabase or Vercel Postgres and copy its connection string.
        </li>
        <li>
          Put it in <code className="rounded bg-surface-muted px-1.5 py-0.5 text-foreground">DATABASE_URL</code> (<code className="rounded bg-surface-muted px-1.5 py-0.5 text-foreground">.env.local</code> or Vercel
          project settings).
        </li>
        <li>
          Create the tables: <code className="rounded bg-surface-muted px-1.5 py-0.5 text-foreground">npm run db:migrate</code>
        </li>
        <li>
          Copy the data: download a backup here (or <code className="rounded bg-surface-muted px-1.5 py-0.5 text-foreground">npm run db:export</code>), switch <code className="rounded bg-surface-muted px-1.5 py-0.5 text-foreground">DATABASE_URL</code>,
          then Restore → Replace all (or <code className="rounded bg-surface-muted px-1.5 py-0.5 text-foreground">npm run db:import -- file.json</code>).
        </li>
      </ol>
    </Section>
  );
}

function ActionTile({ icon, title, text, onClick, disabled, danger }: { icon: ReactNode; title: string; text: string; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex gap-3 rounded-2xl border-2 p-4 text-left transition disabled:opacity-50 [&_svg]:size-6 [&_svg]:shrink-0",
        danger ? "border-accent/30 hover:border-accent hover:bg-accent-soft" : "border-primary/30 hover:border-primary hover:bg-primary-soft",
      )}
    >
      <span className={danger ? "text-accent" : "text-primary"}>{icon}</span>
      <span>
        <span className="block font-semibold">{title}</span>
        <span className="block text-sm text-muted-foreground">{text}</span>
      </span>
    </button>
  );
}

function DangerZone() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <Section icon={<Trash2 />} tone="danger" title="Start over" description="Delete every team, player, tournament and score.">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" asChild>
          <a href="/api/backup" download>
            <Download className="size-5" /> Back up first
          </a>
        </Button>
        <Button variant="danger-soft" onClick={() => setOpen(true)}>
          <Trash2 className="size-5" /> Delete all data
        </Button>
      </div>
      <Confirm
        open={open}
        onOpenChange={setOpen}
        title="Delete all data?"
        description="This empties every table in the database and can't be undone unless you have a backup file."
        confirmLabel="Delete everything"
        icon={<Trash2 className="size-6" />}
        onConfirm={async () => {
          const r = await settle(clearAllDataAction(), { success: "All data deleted" });
          if (r.ok) router.refresh();
        }}
      />
    </Section>
  );
}
