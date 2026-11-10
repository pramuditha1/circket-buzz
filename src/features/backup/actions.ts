"use client";

import { toast } from "sonner";
import { backupFileName, createBackup, markBackedUp } from "@/data/backup";
import { downloadText } from "@/lib/browser";

/** Download a full JSON backup and record the time (drives backup reminders). */
export async function downloadBackupNow(): Promise<void> {
  try {
    const backup = await createBackup();
    downloadText(backupFileName(), JSON.stringify(backup, null, 2));
    await markBackedUp();
    const c = backup.counts;
    toast.success("Backup downloaded", {
      description: `${c.teams} teams · ${c.players} players · ${c.matches} matches`,
    });
  } catch (e) {
    toast.error("Backup failed", { description: e instanceof Error ? e.message : String(e) });
  }
}
