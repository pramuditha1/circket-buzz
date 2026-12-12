"use client";

import { RotateCw, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Shown to guests when a page can't load (e.g. weak signal or the database is busy). */
export default function PublicError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-6 py-16 text-center">
      <div className="mb-4 grid size-16 place-items-center rounded-3xl bg-warning-soft text-warning-soft-foreground">
        <WifiOff className="size-8" />
      </div>
      <h1 className="text-lg font-semibold">Can&apos;t load the scores right now.</h1>
      <p className="mt-1 text-muted-foreground">Check your signal, then try again. The match is not affected.</p>
      <Button size="lg" className="mt-5" onClick={() => retry()}>
        <RotateCw className="size-5" />
        Try again
      </Button>
    </div>
  );
}
