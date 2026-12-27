import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { useState } from "react";
import { setBounceDomainFn } from "../../console/domains.fns";
import type { BounceDomain } from "../../shared/domains";
import { TextField } from "../form/text-field";
import { useSubmit } from "../lib/use-submit";
import { SettingsForm } from "../page/settings-card";

const FIELD_ID = "bounce-name";

const STATUS = {
  unset: { tone: "neutral", label: "Not set", hint: "Not set. This does not hold up your mail." },
  records: { tone: "warning", label: "Records needed", hint: "Add the SPF records above. This does not hold up your mail." },
  waiting: { tone: "info", label: "Confirming", hint: "Records found. Confirming them can take a few hours, and does not hold up your mail." },
  failed: { tone: "danger", label: "Not confirmed", hint: "The records were not found in time. Press Check records to try again." },
  on: { tone: "success", label: "In use", hint: "In use." },
} as const;

const statusOf = (bounce: BounceDomain | null, recordsFound: boolean) => {
  if (!bounce) return STATUS.unset;
  if (bounce.status === "on") return STATUS.on;
  return recordsFound ? STATUS[bounce.status] : STATUS.records;
};

type StatusProps = { bounce: BounceDomain | null; recordsFound: boolean };

/** The bounce domain in use, how far it is, and a way to the form that changes it. */
export function BounceDomainStatus({ bounce, recordsFound, canChange }: StatusProps & { canChange: boolean }) {
  const { tone, label } = statusOf(bounce, recordsFound);
  return (
    <span className="flex flex-wrap items-center gap-2">
      {bounce?.domain}
      <Badge variant={tone}>{label}</Badge>
      {canChange ? (
        <Button variant="link" className="h-auto p-0" onClick={() => document.getElementById(FIELD_ID)?.focus()}>
          {bounce ? "Change bounce domain" : "Set bounce domain"}
        </Button>
      ) : null}
    </span>
  );
}

type FormProps = StatusProps & {
  domainId: string;
  domain: string;
  suggested: string | undefined; // the name the SPF records above use until one is set
};

export function BounceDomainForm({ domainId, domain, bounce, recordsFound, suggested }: FormProps) {
  const nameOf = (full: string) => full.slice(0, -(domain.length + 1));
  const current = bounce ? nameOf(bounce.domain) : "";
  const fallback = nameOf(suggested ?? `send.${domain}`);
  // Filled in when none is set, so creating the usual one is a single click.
  const [name, setName] = useState(current || fallback);
  const { pending, error, run } = useSubmit();
  return (
    <SettingsForm
      title="Bounce domain"
      description="Mail that could not be delivered comes back here by itself. It is not a mailbox, so nobody sends from it or reads it. Using your own domain helps inboxes trust your mail."
      hint={statusOf(bounce, recordsFound).hint}
      dirty={name !== current}
      pending={pending}
      saveLabel="Save bounce domain"
      onSubmit={(event) => {
        event.preventDefault();
        void run(() => setBounceDomainFn({ data: { id: domainId, name } }), "Could not set the bounce domain.", {
          success: "Bounce domain saved",
          description: "Add the SPF records shown for it, if they are not there yet.",
        });
      }}
    >
      <TextField id={FIELD_ID} label="Name" suffix={`.${domain}`} value={name} placeholder={fallback} error={error} maxLength={63} required onChange={(e) => setName(e.target.value)} />
    </SettingsForm>
  );
}
