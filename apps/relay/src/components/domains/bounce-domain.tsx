import { Badge } from "../kit/badge";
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
  /** In a narrow table cell the hint is cut off, so it moves to a tooltip. */
  compact?: boolean;
};

/** The bounce domain in use and how far it is. */
export function BounceDomainStatus({ bounce, recordsFound, compact = false }: Props) {
  const { tone, label, hint } = statusOf(bounce, recordsFound);
  return (
    <div className="flex flex-col items-start gap-1" title={compact ? (hint ?? undefined) : undefined}>
      <span className="flex flex-wrap items-center gap-2">
        {bounce?.domain}
        <Badge variant={tone}>{label}</Badge>
      </span>
      {hint && !compact ? <Hint size="xs">{hint}</Hint> : null}
    </div>
  );
}
