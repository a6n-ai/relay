import { type FormEvent, useEffect, useRef, useState } from "react";
import { TextField } from "../form/text-field";
import { RoleChoice } from "./role-select";
import { inviteMemberFn, suggestMailboxFn } from "../../console/members.fns";
import { FormError, FormBody, FormActions } from "../form/form-parts";
import { ChoiceField } from "../form/choice-field";
import { DomainEmailInput } from "../form/domain-email-input";
import { useSubmit } from "../lib/use-submit";
import type { Grants } from "../../shared/permissions";

type Mode = "mailbox" | "plain";

export function InviteForm({
  done,
  grants,
  domains,
  apps,
  customRoles = [],
}: {
  done: () => void;
  grants: Grants;
  domains: { domain: string; status: string }[];
  apps: { id: string; name: string }[];
  customRoles?: string[];
}) {
  const [mode, setMode] = useState<Mode>(domains.some((d) => d.status === "verified") ? "mailbox" : "plain");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [mailbox, setMailbox] = useState({ local: "", domain: "" });
  // A mailbox must sit on an app, but a person does not choose one: it goes on the first live app.
  const appId = apps[0]?.id ?? "";
  const [role, setRole] = useState("member");
  const { pending, error, run } = useSubmit();
  const withMailbox = mode === "mailbox";
  const address = `${mailbox.local}@${mailbox.domain}`;

  // Follows the name until the person types their own mailbox name.
  const suggested = useRef("");
  useEffect(() => {
    if (!withMailbox || !name.trim() || !mailbox.domain) return;
    if (mailbox.local && mailbox.local !== suggested.current) return;
    const timer = setTimeout(async () => {
      try {
        const { mailbox: found } = await suggestMailboxFn({ data: { name, domain: mailbox.domain } });
        if (!found) return;
        const local = found.split("@")[0];
        const previous = suggested.current;
        suggested.current = local;
        setMailbox((m) => (m.local && m.local !== previous ? m : { ...m, local }));
      } catch {
        // a suggestion is optional, the field stays as typed
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [withMailbox, name, mailbox.domain, mailbox.local]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      await inviteMemberFn({ data: withMailbox ? { kind: "mailbox", name, recoveryEmail: email, mailbox: address, appId, role } : { email, role } });
    }, "Could not send the invite.", { success: "Invite sent", description: email, after: done });
  }

  return (
    <FormBody onSubmit={submit}>
      <ChoiceField
        id="invite-mode"
        label="Account"
        value={mode}
        onChange={(v) => setMode(v as Mode)}
        options={[
          { value: "mailbox", label: "With mailbox", disabled: !domains.some((d) => d.status === "verified") },
          { value: "plain", label: "Without mailbox" },
        ]}
      />
      {withMailbox ? <TextField id="invite-name" label="Name" required value={name} onChange={(e) => setName(e.target.value)} /> : null}
      <TextField
        id="invite-email"
        label={withMailbox ? "Personal email" : "Email"}
        type="email"
        required
        autoFocus={!withMailbox}
        placeholder="name@company.com"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      {withMailbox ? (
        <>
          <DomainEmailInput id="invite-mailbox" label="Mailbox" kind="inbox" domains={domains} value={mailbox} onChange={setMailbox} hint="They sign in with this address. Codes go to their personal email." />
        </>
      ) : null}
      <RoleChoice id="invite-role" value={role} onChange={setRole} grants={grants} custom={customRoles} />
      <FormError message={error} />
      <FormActions
        cancel
        submitLabel="Send invite"
        pending={pending}
        pendingLabel="Sending…"
        disabled={!email.trim() || (withMailbox && (!name.trim() || !mailbox.local || !mailbox.domain || !appId))}
        disabledReason={withMailbox ? "Fill in every field first." : "Enter an email first."}
      />
    </FormBody>
  );
}
