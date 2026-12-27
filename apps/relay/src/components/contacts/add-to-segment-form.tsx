import { type FormEvent, useState } from "react";
import { addMemberFn } from "../../console/segments.fns";
import type { ContactDetailView } from "../../shared/views";
import { ChoiceField } from "../form/choice-field";
import { FormActions, FormBody } from "../form/form-parts";
import { useSubmit } from "../lib/use-submit";
import { AgreedField } from "./agreed-field";

export function AddToSegmentForm({ contact, appLabel, done }: { contact: ContactDetailView; appLabel: (appId: string) => string; done: () => void }) {
  const [segmentId, setSegmentId] = useState(contact.otherSegments.length === 1 ? contact.otherSegments[0].id : "");
  const [email, setEmail] = useState(contact.email !== null);
  const [whatsapp, setWhatsapp] = useState(false);
  const { pending, run } = useSubmit();

  async function submit(event: FormEvent) {
    event.preventDefault();
    await run(
      () =>
        addMemberFn({
          data: {
            segmentId,
            member: { email: email && contact.email ? contact.email : undefined, phone: contact.phone ?? undefined },
            whatsappAgreed: whatsapp,
          },
        }),
      "Could not add this person to the segment.",
      { success: "Added to segment", after: done },
    );
  }

  return (
    <FormBody onSubmit={submit}>
      <ChoiceField
        id="add-to-list"
        label="Segment"
        value={segmentId}
        onChange={setSegmentId}
        options={contact.otherSegments.map((l) => ({ value: l.id, label: l.name, description: appLabel(l.appId) }))}
      />
      <div className="grid gap-3">
        {contact.email ? <AgreedField checked={email} onChange={setEmail} label="They agreed to email" /> : null}
        {contact.phone ? <AgreedField checked={whatsapp} onChange={setWhatsapp} label="They agreed to WhatsApp messages" /> : null}
      </div>
      <FormActions
        cancel
        submitLabel="Add to segment"
        pending={pending}
        pendingLabel="Adding…"
        disabled={!segmentId || !(email || whatsapp)}
        disabledReason={segmentId ? "Tick what they agreed to." : "Choose a segment first."}
      />
    </FormBody>
  );
}
