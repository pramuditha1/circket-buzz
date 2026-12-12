import "server-only";

/** Runs a loader; logs and returns null on failure so one broken panel doesn't blank the page. */
export async function safeLoad<T>(label: string, load: () => Promise<T>): Promise<T | null> {
  try {
    return await load();
  } catch (e) {
    // redirect()/notFound() must keep propagating.
    if (e && typeof e === "object" && "digest" in e && typeof (e as { digest?: unknown }).digest === "string" && (e as { digest: string }).digest.startsWith("NEXT_")) throw e;
    console.error(`[admin] ${label} failed:`, e);
    return null;
  }
}
