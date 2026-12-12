/**
 * Tiny env loader for tsx scripts: reads `.env.local`, then `.env`, and only sets variables
 * that are NOT already in process.env (so `MONGODB_URI=… npm run db:seed` always wins).
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";

export function loadEnv(files: string[] = [".env.local", ".env"]): void {
  for (const f of files) {
    const path = resolve(process.cwd(), f);
    if (!existsSync(path)) continue;
    try {
      const vars = parseEnv(readFileSync(path, "utf8")) as Record<string, string>;
      for (const [k, v] of Object.entries(vars)) {
        if (process.env[k] === undefined) process.env[k] = v;
      }
    } catch (e) {
      console.warn(`Could not read ${f}: ${(e as Error).message}`);
    }
  }
}
