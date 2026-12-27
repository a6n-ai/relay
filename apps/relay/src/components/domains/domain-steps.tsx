import { CircleAlertIcon, CircleCheckIcon, CircleDashedIcon } from "lucide-react";
import { formatWhen } from "../lib/format-date";

const ICON = {
  done: <CircleCheckIcon className="size-4 text-success" aria-hidden />,
  waiting: <CircleDashedIcon className="size-4 text-muted-foreground" aria-hidden />,
  failed: <CircleAlertIcon className="size-4 text-destructive" aria-hidden />,
};

function Step({ state, title, note }: { state: keyof typeof ICON; title: string; note?: string }) {
  return (
    <li className="flex items-center gap-2 text-sm">
      {ICON[state]}
      <span className="font-medium">{title}</span>
      {note ? <span className="text-muted-foreground">{note}</span> : null}
    </li>
  );
}

/** Where a domain is on the way to sending. Not shown once it is verified. */
export function DomainSteps({ domain: d }: { domain: { status: "pending" | "verified" | "failed"; createdAt: Date } }) {
  const failed = d.status === "failed";
  return (
    <ol className="flex flex-wrap gap-x-10 gap-y-3" aria-label="Domain setup">
      <Step state="done" title="Domain added" note={formatWhen(d.createdAt)} />
      <Step
        state={failed ? "failed" : "waiting"}
        title={failed ? "DNS check failed" : "Checking DNS"}
        note={failed ? "Check the records below" : "Can take a few hours"}
      />
      <Step state="waiting" title="Ready to send" />
    </ol>
  );
}
