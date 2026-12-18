import type { Shell } from "../../shared/views";

const TTL_MS = 30_000;
let entry: { at: number; href: string; shell: Shell } | null = null;
let hold = false;

// A page change reuses the shell fetched in the last 30 s, so moving around mail does not refetch the sidebar's data.
// A same-page refresh (router.invalidate after a save, the poll) refetches it, unless the caller asked to keep it.
export async function cachedShell(href: string, load: () => Promise<Shell | null>): Promise<Shell | null> {
  if (typeof window === "undefined") return load(); // the server module is shared across requests: never cache there
  const keep = hold;
  hold = false;
  if (entry && Date.now() - entry.at < TTL_MS && (keep || entry.href !== href)) {
    entry.href = href;
    return entry.shell;
  }
  const shell = await load();
  entry = shell ? { at: Date.now(), href, shell } : null;
  return shell;
}

// The first page came from the server with its shell, so the first click needs no second lookup.
export function seedShell(href: string, shell: Shell) {
  if (typeof window !== "undefined" && !entry) entry = { at: Date.now(), href, shell };
}

/** The next same-page refresh keeps the cached shell (opening a conversation refreshes only mail). */
export function keepShellOnce() {
  hold = true;
}

export function clearShell() {
  entry = null;
}
