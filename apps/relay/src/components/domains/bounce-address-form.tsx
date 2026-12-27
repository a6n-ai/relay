import { useState } from "react";
import { setBounceDomainFn } from "../../console/domains.fns";
import { TextField } from "../form/text-field";
import { useSubmit } from "../lib/use-submit";
import { SettingsForm } from "../page/settings-card";

type Props = {
  domainId: string;
  domain: string;
  bounce: { domain: string; on: boolean } | null;
  suggested: string | undefined; // the name the SPF records above use until one is set
};

export function BounceAddressForm({ domainId, domain, bounce, suggested }: Props) {
  const nameOf = (full: string) => full.slice(0, -(domain.length + 1));
  const current = bounce ? nameOf(bounce.domain) : "";
  const fallback = nameOf(suggested ?? `send.${domain}`);
  // Filled in when none is set, so creating the usual one is a single click.
  const [name, setName] = useState(current || fallback);
  const { pending, error, run } = useSubmit();
  const hint = !bounce ? "Not set. Mail still goes out." : bounce.on ? "In use." : "Waiting for the SPF records above.";
  return (
    <SettingsForm
      title="Bounce address"
      description="Where mail that could not be delivered comes back to. Using your own domain helps inboxes trust your mail."
      hint={hint}
      dirty={name !== current}
      pending={pending}
      saveLabel="Save bounce address"
      onSubmit={(event) => {
        event.preventDefault();
        void run(() => setBounceDomainFn({ data: { id: domainId, name } }), "Could not set the bounce address.", {
          success: "Bounce address saved",
          description: "Add the SPF records shown for it, if they are not there yet.",
        });
      }}
    >
      <TextField id="bounce-name" label="Name" suffix={`.${domain}`} value={name} placeholder={fallback} error={error} maxLength={63} required onChange={(e) => setName(e.target.value)} />
    </SettingsForm>
  );
}
