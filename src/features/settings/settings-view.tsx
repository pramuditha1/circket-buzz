"use client";

import {
  Combine,
  Download,
  FileJson,
  HardDrive,
  Palette,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ThemePicker } from "@/components/theme";
import { Button } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/misc";
import { Confirm } from "@/components/ui/modal";
import { BackupError, clearAllData, parseBackup, restoreBackup, type BackupFile, type RestoreMode } from "@/data/backup";
import { useCounts, useMeta } from "@/data/hooks";
import { META_KEYS } from "@/domain/types";
import { downloadBackupNow } from "@/features/backup/actions";
import { formatBytes, getStorageStatus, requestPersistentStorage, type StorageStatus } from "@/lib/browser";
import { cn, formatDateTime, plural, timeAgo } from "@/lib/utils";

export function SettingsView() {
  return (
    <>
      <PageHeader icon={<Settings />} title="Settings" subtitle="Backups, storage and appearance" />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <BackupCard />
        <RestoreCard />
        <StorageCard />
        <div className="space-y-6">
          <Section icon={<Palette />} title="Appearance" description="Light is easiest to read outdoors.">
            <ThemePicker />
          </Section>
          <DangerZone />
        </div>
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
}: {
  icon: ReactNode;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  tone?: "primary" | "warning" | "danger";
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
        <div>
          <h2 className="text-lg font-bold">{title}</h2>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
      </div>
      {children}
    </Card>
  );
}

function BackupCard() {
  const counts = useCounts();
  const lastBackupAt = useMeta<string>(META_KEYS.lastBackupAt);
  return (
    <Section
      icon={<HardDrive />}
      title="Back up"
      tone={lastBackupAt ? "primary" : "warning"}
      description={lastBackupAt ? `Last backup ${timeAgo(lastBackupAt)} (${formatDateTime(lastBackupAt)})` : "You haven't backed up yet."}
    >
      <p className="text-sm text-muted-foreground">
        Downloads one <strong>.json</strong> file with all your teams, players, tournaments and scores. Keep it in
        Google Drive, OneDrive or email. You can restore it on any device.
      </p>
      {counts && (
        <p className="mt-3 text-sm font-medium">
          {plural(counts.teams, "team")} · {plural(counts.players, "player")} · {plural(counts.tournaments, "tournament")}
        </p>
      )}
      <Button className="mt-5 w-full sm:w-auto" size="lg" onClick={downloadBackupNow}>
        <Download className="size-5" /> Download backup
      </Button>
    </Section>
  );
}

function RestoreCard() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ name: string; backup: BackupFile } | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onFile(file: File | undefined) {
    if (!file) return;
    try {
      const backup = parseBackup(await file.text());
      setPending({ name: file.name, backup });
    } catch (e) {
      toast.error("Can't use that file", {
        description: e instanceof BackupError ? e.message : String(e),
      });
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function restore(mode: RestoreMode) {
    if (!pending) return;
    setBusy(true);
    try {
      const s = await restoreBackup(pending.backup, mode);
      const w = s.written;
      toast.success(mode === "replace" ? "Backup restored" : "Backup merged", {
        description:
          `${plural(w.teams, "team")}, ${plural(w.players, "player")}, ${plural(w.matches, "match", "matches")} written` +
          (mode === "merge" && s.skipped.players + s.skipped.teams > 0 ? " · newer local copies kept" : ""),
      });
      setPending(null);
    } catch (e) {
      toast.error("Restore failed. Nothing was changed.", { description: String(e) });
    } finally {
      setBusy(false);
    }
  }

  const c = pending?.backup.counts;

  return (
    <Section icon={<Upload />} title="Restore" description="Load a Crease backup file.">
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => void onFile(e.target.files?.[0])}
      />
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
                <p className="text-sm text-muted-foreground">Saved {formatDateTime(pending.backup.exportedAt)}</p>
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
            <ActionTile
              icon={<Combine />}
              title="Merge"
              text="Add what's new. Where both copies exist, the newer one wins."
              onClick={() => restore("merge")}
              disabled={busy}
            />
            <ActionTile
              icon={<RefreshCw />}
              title="Replace all"
              text="Wipe this device and load the backup exactly."
              onClick={() => setConfirmReplace(true)}
              disabled={busy}
              danger
            />
          </div>
        </div>
      )}
      <Confirm
        open={confirmReplace}
        onOpenChange={setConfirmReplace}
        title="Replace all data?"
        description="Everything currently on this device will be replaced by the backup. Download a backup first if you might need the current data."
        confirmLabel="Replace all"
        icon={<RefreshCw className="size-6" />}
        onConfirm={() => restore("replace")}
      />
    </Section>
  );
}

function ActionTile({
  icon,
  title,
  text,
  onClick,
  disabled,
  danger,
}: {
  icon: ReactNode;
  title: string;
  text: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex gap-3 rounded-2xl border-2 p-4 text-left transition disabled:opacity-50 [&_svg]:size-6 [&_svg]:shrink-0",
        danger
          ? "border-accent/30 hover:border-accent hover:bg-accent-soft"
          : "border-primary/30 hover:border-primary hover:bg-primary-soft",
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

function StorageCard() {
  const [status, setStatus] = useState<StorageStatus | null>(null);

  useEffect(() => {
    let alive = true;
    void getStorageStatus().then((s) => alive && setStatus(s));
    return () => {
      alive = false;
    };
  }, []);

  async function protect() {
    const ok = await requestPersistentStorage();
    setStatus(await getStorageStatus());
    if (ok) toast.success("Storage protected", { description: "The browser won't clear Crease data to free space." });
    else
      toast.warning("The browser declined", {
        description: "Installing Crease to your home screen usually helps. Keep taking backups.",
      });
  }

  const persisted = status?.persisted;

  return (
    <Section
      icon={persisted ? <ShieldCheck /> : <ShieldAlert />}
      tone={persisted ? "primary" : "warning"}
      title="Storage on this device"
      description={
        !status
          ? "Checking…"
          : !status.supported
            ? "This browser can't report storage protection."
            : persisted
              ? "Protected: the browser won't auto-clear your data."
              : "Not protected: the browser may clear data when space is low."
      }
    >
      {status?.usageBytes !== undefined && (
        <p className="text-sm">
          Using <strong>{formatBytes(status.usageBytes)}</strong>
          {status.quotaBytes ? ` of ${formatBytes(status.quotaBytes)} available` : ""}
        </p>
      )}
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        <li>Data is saved in this browser only (IndexedDB). Nothing is uploaded.</li>
        <li>
          On iPhone/iPad, use <strong>Share → Add to Home Screen</strong>. Safari may clear data for sites you
          haven&apos;t opened in 7 days.
        </li>
        <li>Clearing &quot;site data&quot; in the browser deletes everything, so keep backups.</li>
      </ul>
      {status?.supported && !persisted && (
        <Button className="mt-5" variant="soft" onClick={protect}>
          <ShieldCheck className="size-5" /> Protect my data
        </Button>
      )}
    </Section>
  );
}

function DangerZone() {
  const [open, setOpen] = useState(false);
  return (
    <Section icon={<Trash2 />} tone="danger" title="Start over" description="Delete every team, player, tournament and score on this device.">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={downloadBackupNow}>
          <Download className="size-5" /> Back up first
        </Button>
        <Button variant="danger-soft" onClick={() => setOpen(true)}>
          <Trash2 className="size-5" /> Delete all data
        </Button>
      </div>
      <Confirm
        open={open}
        onOpenChange={setOpen}
        title="Delete all data?"
        description="This can't be undone unless you have a backup file."
        confirmLabel="Delete everything"
        icon={<Trash2 className="size-6" />}
        onConfirm={async () => {
          await clearAllData();
          toast.success("All data deleted");
        }}
      />
    </Section>
  );
}
