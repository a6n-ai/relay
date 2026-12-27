import { CircleAlertIcon, CircleCheckIcon, CircleDashedIcon } from "lucide-react";
import type { ReactNode } from "react";
import { formatWhen } from "../lib/format-date";

type Domain = { status: "pending" | "verified" | "failed"; createdAt: Date; verifiedAt: Date | null };

const ICON = {
  done: <CircleCheckIcon className="size-4 text-success" aria-hidden />,
  waiting: <CircleDashedIcon className="size-4 text-muted-foreground" aria-hidden />,
  failed: <CircleAlertIcon className="size-4 text-destructive" aria-hidden />,
};

function Step({ state, title, note }: { state: keyof typeof ICON; title: string; note: ReactNode }) {
  return (
    <li className="flex items-center gap-2 text-sm">
      {ICON[state]}
      <span className="font-medium">{title}</span>
      <span className="text-muted-foreground">{note}</span>
    </li>
  );
}

/** Where a domain is on the way to sending. */
export function DomainSteps({ domain: d }: { domain: Domain }) {
  const verified = d.status === "verified";
  const failed = d.status === "failed";
  return (
    <ol className="flex flex-wrap gap-x-8 gap-y-2" aria-label="Domain setup">
      <Step state="done" title="Domain added" note={formatWhen(d.createdAt)} />
      <Step
        state={verified ? "done" : failed ? "failed" : "waiting"}
        title={verified ? "DNS checked" : failed ? "DNS check failed" : "Checking DNS"}
        note={verified ? null : failed ? "Check the records below" : "Can take a few hours"}
      />
      <Step state={verified ? "done" : "waiting"} title="Ready to send" note={verified && d.verifiedAt ? formatWhen(d.verifiedAt) : null} />
    </ol>
  );
}
