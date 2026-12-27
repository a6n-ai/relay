import { type FormEvent, useState } from "react";
import { addMemberFn } from "../../console/lists.fns";
import type { ContactDetailView } from "../../shared/views";
import { ChoiceField } from "../form/choice-field";
import { FormActions, FormBody, FormError } from "../form/form-parts";
import { useSubmit } from "../lib/use-submit";
import { AgreedField } from "./agreed-field";

export function AddToListForm({ contact, appLabel, done }: { contact: ContactDetailView; appLabel: (appId: string) => string; done: () => void }) {
  const [listId, setListId] = useState(contact.otherLists.length === 1 ? contact.otherLists[0].id : "");
  const [email, setEmail] = useState(contact.email !== null);
  const [whatsapp, setWhatsapp] = useState(false);
  const { pending, error, run } = useSubmit();

  async function submit(event: FormEvent) {
    event.preventDefault();
    await run(
      () =>
        addMemberFn({
          data: {
            listId,
            member: { email: email && contact.email ? contact.email : undefined, phone: contact.phone ?? undefined },
            whatsappAgreed: whatsapp,
          },
        }),
      "Could not add this person to the list.",
      { success: "Added to list", after: done },
    );
  }

  return (
    <FormBody onSubmit={submit}>
      <ChoiceField
        id="add-to-list"
        label="List"
        value={listId}
        onChange={setListId}
        options={contact.otherLists.map((l) => ({ value: l.id, label: l.name, description: appLabel(l.appId) }))}
      />
      <div className="grid gap-3">
        {contact.email ? <AgreedField checked={email} onChange={setEmail} label="They agreed to email" /> : null}
        {contact.phone ? <AgreedField checked={whatsapp} onChange={setWhatsapp} label="They agreed to WhatsApp messages" /> : null}
      </div>
      <FormError message={error} />
      <FormActions
        cancel
        submitLabel="Add to list"
        pending={pending}
        pendingLabel="Adding…"
        disabled={!listId || !(email || whatsapp)}
        disabledReason={listId ? "Tick what they agreed to." : "Choose a list first."}
      />
    </FormBody>
  );
}
