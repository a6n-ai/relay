import { Button } from "@foundry/ui/admin/button";
import { Note } from "@foundry/ui/admin/note";
import { Card, CardContent, CardHeader, CardTitle } from "@foundry/ui/card";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { type fetchSendingHealth, requestHealthReviewFn } from "../console/sending-health.fns";
import { Hint } from "./form/text";
import { formatWhen } from "./lib/format-date";
import { runAction } from "./lib/run-action";
import { useCan } from "./lib/use-can";

type Health = NonNullable<Awaited<ReturnType<typeof fetchSendingHealth>>>;

export const healthPercent = (rate: number) => `${(rate * 100).toFixed(2)}%`;

const WHY = {
  complaint_rate_high: "Too many people marked recent mail as spam. Send only to people who asked for it, and leave out anyone who has not opened it in months.",
  bounce_rate_high: "Too many addresses on recent mail bounced. Remove old, bought or guessed addresses from your segments.",
};

function ReviewButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  async function ask() {
    setPending(true);
    await runAction(() => requestHealthReviewFn(), "Review requested", () => router.invalidate(), "Could not ask for a review.");
    setPending(false);
  }
  return (
    <Button variant="outline" onClick={ask} disabled={pending}>
      {pending ? "Requesting…" : "Request review"}
    </Button>
  );
}

// Shown only while sending needs attention, on the pages where campaigns are planned.
export function SendingHealthBanner({ health }: { health: Health | null | undefined }) {
  const canAsk = useCan({ sending: ["write"] });
  if (!health?.reason) return null;
  const held = health.level === "hold" && health.overrideUntil === null;
  const next = !held
    ? health.overrideUntil === null
      ? "If this gets worse, campaigns go on hold."
      : `The hold is lifted until ${formatWhen(health.overrideUntil)}.`
    : health.reviewAt
      ? `Review requested ${formatWhen(health.reviewAt)}.`
      : "Then request a review.";
  return (
    <Note variant={held ? "error" : "warning"} fill role="status" action={held && canAsk && !health.reviewAt ? <ReviewButton /> : undefined}>
      {held ? "Campaigns are on hold. " : ""}
      {WHY[health.reason]} {next}
    </Note>
  );
}

export function SendingHealthCard({ health }: { health: Health }) {
  const { rates } = health;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Sending health</CardTitle>
        <Hint>{rates ? "Highest rates in the last 7 days." : "Shown once you have sent 200 messages in 7 days."}</Hint>
      </CardHeader>
      {rates ? (
        <CardContent className="grid gap-2">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="text-muted-foreground">Marked as spam</span>
            <span className="tabular-nums">{healthPercent(rates.complaint)}</span>
          </div>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="text-muted-foreground">Bounced</span>
            <span className="tabular-nums">{healthPercent(rates.bounce)}</span>
          </div>
          <Hint>Campaigns go on hold above 0.08% spam (at least 2 reports) or 4% bounces.</Hint>
        </CardContent>
      ) : null}
    </Card>
  );
}
