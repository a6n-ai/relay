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
  bounce: BounceDomain | null;
  recordsFound: boolean;
  /** Set to link to that domain's Bounces page. */
  linkTo?: string;
};

/** The bounce domain in use and how far it is. */
export function BounceDomainStatus({ bounce, recordsFound, linkTo }: Props) {
  const { tone, label, hint } = statusOf(bounce, recordsFound);
  return (
    <div className="flex flex-col items-start gap-1">
      <span className="flex flex-wrap items-center gap-2">
        {bounce?.domain}
        <Badge variant={tone}>{label}</Badge>
      </span>
      {hint ? <Hint size="xs">{hint}</Hint> : null}
      {linkTo ? (
        <Button variant="link" className="px-0" render={<Link to="/domains/$domainId" params={{ domainId: linkTo }} search={{ tab: "bounces" }} />}>
          View bounce details
        </Button>
      ) : null}
    </div>
  );
}
