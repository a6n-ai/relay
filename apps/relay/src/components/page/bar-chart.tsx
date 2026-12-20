import { dayName } from "../lib/format-date";

type Bar = { day: string; value: number };

const DAY_MS = 86_400_000;

// Fills the calendar days up to the last one with data, so a quiet day shows as a gap and not as a missing bar.
export function lastDays(rows: Bar[], count: number): Bar[] {
  const last = rows.at(-1);
  if (!last) return [];
  const byDay = new Map(rows.map((r) => [r.day, r.value]));
  const end = Date.parse(`${last.day}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) => {
    const day = new Date(end - (count - 1 - i) * DAY_MS).toISOString().slice(0, 10);
    return { day, value: byDay.get(day) ?? 0 };
  });
}

export function BarChart({ bars, label }: { bars: Bar[]; label: string }) {
  const top = Math.max(1, ...bars.map((b) => b.value));
  return (
    <figure className="flex h-full flex-col gap-2" aria-label={label}>
      <div className="relative flex min-h-44 flex-1 items-end gap-1.5 border-b">
        <div aria-hidden="true" className="absolute inset-x-0 top-0 border-t border-dashed" />
        <div aria-hidden="true" className="absolute inset-x-0 top-1/2 border-t border-dashed" />
        {bars.map((b) => (
          <div key={b.day} className="group relative flex h-full min-w-0 flex-1 items-end" title={`${dayName(b.day)}: ${b.value.toLocaleString("en-CA")}`}>
            <div className="w-full rounded-t-sm bg-primary transition-opacity group-hover:opacity-70" style={{ height: `${b.value === 0 ? 0 : Math.max(2, (b.value / top) * 100)}%` }} />
          </div>
        ))}
      </div>
      <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
        <span>{bars[0] ? dayName(bars[0].day) : null}</span>
        <span>{bars.some((b) => b.value > 0) ? `${top.toLocaleString("en-CA")} peak` : "Nothing sent"}</span>
        <span>{bars.at(-1) ? dayName(bars.at(-1)!.day) : null}</span>
      </div>
    </figure>
  );
}
