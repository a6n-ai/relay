import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { Link } from "@tanstack/react-router";
import type { BounceDomain } from "../../shared/domains";
import { Hint } from "../form/text";

const STATUS = {
  unset: { tone: "neutral", label: "Not set", hint: "This does not hold up your mail." },
  records: { tone: "warning", label: "Records needed", hint: "Add the SPF records below. This does not hold up your mail." },
  waiting: { tone: "info", label: "Confirming", hint: "This can take a few hours and does not hold up your mail." },
  failed: { tone: "danger", label: "Not confirmed", hint: "The records were not found in time. Press Check records to try again." },
  on: { tone: "success", label: "In use", hint: null },
} as const;

const statusOf = (bounce: BounceDomain | null, recordsFound: boolean) => {
  if (!bounce) return STATUS.unset;
  if (bounce.status === "on") return STATUS.on;
  return recordsFound ? STATUS[bounce.status] : STATUS.records;
};

type Props = {
  domainId: string;
  domain: string;
  bounce: BounceDomain | null;
  recordsFound: boolean;
  canChange: boolean;
  canReadBounces: boolean;
};

/** The bounce domain in use, how far it is, and the ways to change it and to see what bounced. */
export function BounceDomainStatus({ domainId, domain, bounce, recordsFound, canChange, canReadBounces }: Props) {
  const { tone, label, hint } = statusOf(bounce, recordsFound);
  return (
    <div className="flex flex-col gap-1">
      <span className="flex flex-wrap items-center gap-2">
        {bounce?.domain}
        <Badge variant={tone}>{label}</Badge>
      </span>
      {hint ? <Hint size="xs">{hint}</Hint> : null}
      <span className="flex flex-wrap gap-x-4">
        {canChange ? (
          <Button variant="link" className="px-0" render={<Link to="/domains/$domainId/bounce" params={{ domainId }} />}>
            {bounce ? "Change bounce domain" : "Set bounce domain"}
          </Button>
        ) : null}
        {canReadBounces ? (
          <Button variant="link" className="px-0" render={<Link to="/messages/bounces" search={{ domain }} />}>
            View bounces
          </Button>
        ) : null}
      </span>
    </div>
  );
}
