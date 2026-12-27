import { type FormEvent, useState } from "react";
import { giveMailboxFn } from "../../console/domains.fns";
import { DomainEmailInput } from "../form/domain-email-input";
import { FormActions, FormBody } from "../form/form-parts";
import { useSubmit } from "../lib/use-submit";

// The mailbox goes on the workspace's first live app, as it does for an invite.
export function GiveMailboxForm({ member, domains, appId, done }: { member: { id: string; email: string }; domains: { domain: string; status: string }[]; appId: string; done: () => void }) {
  const [mailbox, setMailbox] = useState({ local: member.email.split("@")[0], domain: "" });
  const { pending, run } = useSubmit();
  const email = `${mailbox.local}@${mailbox.domain}`;

  async function submit(event: FormEvent) {
    event.preventDefault();
    await run(
      () => giveMailboxFn({ data: { memberId: member.id, email, appId } }),
      "Could not add the mailbox.",
      { success: "Mailbox added", description: email, after: done },
    );
  }

  return (
    <FormBody onSubmit={submit}>
      <DomainEmailInput id="give-mailbox" label="Mailbox" kind="inbox" autoFocus domains={domains} value={mailbox} onChange={setMailbox} hint={`They still sign in with ${member.email}.`} />
      <FormActions cancel submitLabel="Give mailbox" pending={pending} pendingLabel="Adding…" disabled={!mailbox.local || !mailbox.domain} disabledReason="Enter a mailbox name first." />
    </FormBody>
  );
}
