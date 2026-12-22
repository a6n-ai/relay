import type { Channel, Kind, PrefRow } from "./types";

export const MAX_ATTEMPTS = 6;
const LEASE_MS = 120_000;
export const BATCH = 25;
export { LEASE_MS };

/** 1m, 4m, 16m, 64m, 256m for attempts 1..5. */
export function backoffMs(attempts: number): number {
  return 60_000 * 4 ** (attempts - 1);
}

/**
 * Which channels a send uses. A suppressed channel never sends (a bounce or STOP is a fact, whatever the prefs say).
 * A preference row for this channel and kind decides; with none, the channel is on.
 * `kind` defaults to transactional so a caller that forgets cannot mail marketing.
 */
export function resolveChannels(wanted: Channel[], prefs: PrefRow[], opts: { kind?: Kind; suppressed?: Channel[] } = {}): Channel[] {
  const kind = opts.kind ?? "transactional";
  const suppressed = new Set(opts.suppressed ?? []);
  const byKey = new Map(prefs.map((p) => [`${p.channel}:${p.kind}`, p]));
  return wanted.filter((c) => !suppressed.has(c) && (byKey.get(`${c}:${kind}`)?.enabled ?? true));
}
