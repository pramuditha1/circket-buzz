"use client";

import { Download, Gauge, Leaf, Zap } from "lucide-react";
import { useState } from "react";
import { buttonClasses } from "@/components/ui/button";
import { ChoiceTiles } from "@/components/ui/choice";
import { Card } from "@/components/ui/misc";
import type { LiveSpeed } from "@/contracts/models";
import { SectionTitle } from "@/features/admin/ui/layout";
import { useAdminAction } from "@/features/admin/ui/use-action";
import { setLiveSpeedAction } from "@/server/actions/settings";

export function SettingsView({ speed, db }: { speed: LiveSpeed; db: { ok: boolean; ms: number } | null }) {
  const [value, setValue] = useState<LiveSpeed>(speed);
  const { run, pending } = useAdminAction();

  function change(next: LiveSpeed) {
    const before = value;
    setValue(next);
    run(() => setLiveSpeedAction(next), {
      success: next === "saver" ? "Saver on: scores update every 10 seconds" : "Normal: scores update every 3 seconds",
      onFail: () => {
        setValue(before);
      },
    });
  }

  return (
    <>
      <SectionTitle className="mt-0">Live updates for viewers</SectionTitle>
      <Card className="p-4">
        <ChoiceTiles<LiveSpeed>
          label="Live updates"
          value={value}
          onChange={(v) => !pending && change(v)}
          columns={2}
          options={[
            { value: "normal", label: "Normal", hint: "Every 3 seconds", icon: <Zap /> },
            { value: "saver", label: "Saver", hint: "Every 10 seconds", icon: <Leaf /> },
          ]}
        />
        <p className="mt-3 text-[15px] text-muted-foreground">
          Keep <strong className="text-foreground">Normal</strong>. Switch to <strong className="text-foreground">Saver</strong> only if the app gets slow
          with many people watching. Scoring is not affected.
        </p>
      </Card>

      <SectionTitle>Backup</SectionTitle>
      <Card className="p-4">
        <p className="text-[15px] text-muted-foreground">
          Download all teams, players, tournaments and scores as one file. Do this at the end of the day.
        </p>
        <a href="/api/admin/backup" download className={buttonClasses("outline", "lg", "mt-3 w-full")}>
          <Download className="size-5" />
          Download backup
        </a>
      </Card>

      {db && (
        <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
          <Gauge className="size-4" />
          {db.ok ? `Database is working (${db.ms} ms).` : "The database did not answer. Check the internet connection."}
        </p>
      )}
    </>
  );
}
