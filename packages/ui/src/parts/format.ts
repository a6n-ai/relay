const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export function formatWhen(at: number, now = Date.now()): string {
  const diff = now - at;
  if (!Number.isFinite(at)) return "-";
  if (diff < 0) return new Date(at).toISOString().slice(0, 16).replace("T", " ");
  if (diff < MIN) return "just now";
  if (diff < HOUR) return `${Math.floor(diff / MIN)}m ago`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)}h ago`;
  if (diff < 7 * DAY) return `${Math.floor(diff / DAY)}d ago`;
  return new Date(at).toISOString().slice(0, 10);
}
