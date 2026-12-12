"use client";

import { RotateCw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function AdminError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="flex flex-col items-center rounded-3xl border-2 border-dashed border-border px-6 py-12 text-center">
      <div className="mb-4 grid size-16 place-items-center rounded-3xl bg-warning-soft text-warning-soft-foreground">
        <TriangleAlert className="size-8" />
      </div>
      <h1 className="text-lg font-semibold">Something went wrong.</h1>
      <p className="mt-1 max-w-sm text-muted-foreground">Check your signal, then try again.</p>
      <Button size="lg" className="mt-5" onClick={() => retry()}>
        <RotateCw className="size-5" />
        Try again
      </Button>
    </div>
  );
}
