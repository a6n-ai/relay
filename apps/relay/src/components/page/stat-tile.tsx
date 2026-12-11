import { Card, CardContent } from "@foundry/ui/card";
import { Hint } from "../form/text";

export function StatTile({ label, value, rate }: { label: string; value: string; rate?: string }) {
  return (
    <Card>
      <CardContent className="grid gap-1">
        <Hint size="xs">{label}</Hint>
        <p className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
          <span className="text-2xl font-medium">{value}</span>
          {rate ? <span className="text-sm text-muted-foreground">{rate}</span> : null}
        </p>
      </CardContent>
    </Card>
  );
}
