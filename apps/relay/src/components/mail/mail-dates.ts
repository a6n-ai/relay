const DAY_MS = 86_400_000;

function utcParts(ms: number, tz = "UTC"): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(ms)) {
    out[p.type] = p.value;
  }
  return out;
}

export function dayKey(ms: number, tz = "UTC"): string {
  if (!Number.isFinite(ms)) return "";
  const p = utcParts(ms, tz);
  return `${p.year}-${p.month}-${p.day}`;
}

function dayEpoch(ms: number, tz = "UTC"): number {
  const p = utcParts(ms, tz);
  return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day));
}

export function formatMessageTime(ms: number, tz = "UTC"): string {
  if (!Number.isFinite(ms)) return "—";
  const p = utcParts(ms, tz);
  return `${p.hour}:${p.minute}`;
}

export function formatDaySeparator(ms: number, now: number, tz = "UTC"): string {
  if (!Number.isFinite(ms)) return "—";
  const diffDays = Math.round((dayEpoch(now, tz) - dayEpoch(ms, tz)) / DAY_MS);
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  const sameYear = utcParts(ms, tz).year === utcParts(now, tz).year;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(ms);
}

export function formatListTime(ms: number, now: number, tz = "UTC"): string {
  if (!Number.isFinite(ms)) return "—";
  const diffDays = Math.round((dayEpoch(now, tz) - dayEpoch(ms, tz)) / DAY_MS);
  if (diffDays === 0) return formatMessageTime(ms, tz);
  if (diffDays === 1) return "Yesterday";
  if (diffDays > 1 && diffDays < 7) {
    return new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(ms);
  }
  return formatDaySeparator(ms, now, tz);
}
