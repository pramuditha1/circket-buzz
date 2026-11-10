import type { Metadata } from "next";
import { SettingsView } from "@/features/settings/settings-view";
import { databaseInfo } from "@/server/services/backup";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const result = await databaseInfo().then(
    (info) => ({ info, error: undefined }),
    (e: unknown) => ({ info: null, error: e instanceof Error ? e.message : String(e) }),
  );
  return <SettingsView info={result.info} error={result.error} />;
}
