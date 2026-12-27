import { Card, CardContent } from "@foundry/ui/card";
import { Skeleton } from "@foundry/ui/skeleton";
import { Hint } from "../form/text";

/** `value` is undefined while the page loads. */
type Stat = { label: string; value: string | undefined; rate?: string };

function Figure({ label, value, rate }: Stat) {
  return (
    <div className="grid min-w-0 gap-1">
      <Hint size="xs">{label}</Hint>
      <div className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
        {value === undefined ? <Skeleton className="h-8 w-16" /> : <span className="text-2xl font-medium">{value}</span>}
        {rate ? <span className="text-sm text-muted-foreground">{rate}</span> : null}
      </div>
    </div>
  );
}

export function StatTile(stat: Stat) {
  return (
    <Card>
      <CardContent>
        <Figure {...stat} />
      </CardContent>
    </Card>
  );
}

export function StatStrip({ stats }: { stats: Stat[] }) {
  return (
    <Card>
      <CardContent className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map((s) => (
          <Figure key={s.label} {...s} />
        ))}
      </CardContent>
    </Card>
  );
}
