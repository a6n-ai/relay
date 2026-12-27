import { showError } from "@foundry/ui/toast";
import { type FormEvent, useId, useState } from "react";
import { createContactFn, updateContactDetailsFn } from "../../console/contacts.fns";
import { LABEL_MAX, NAME_MAX } from "../../shared/limits";
import { emailSchema, typedPhoneSchema } from "../../shared/schemas";
import type { ContactDetailView } from "../../shared/views";
import { splitTags } from "../campaigns/edit-labels-dialog";
import { FixedField } from "../form/fixed-field";
import { FormActions, FormBody } from "../form/form-parts";
import { TextField } from "../form/text-field";
import { useSubmit } from "../lib/use-submit";

export const PHONE_HINT = "Include the country code, like +65 8123 4567.";
export const PHONE_ERROR = "Enter a full number, starting with + and the country code.";

export const contactName = (c: { firstName: string | null; lastName: string | null; email: string | null; phone: string | null }): string =>
  [c.firstName, c.lastName].filter(Boolean).join(" ") || c.email || c.phone || "Contact";

// Adds a contact, or edits the one given.
export function ContactForm({ contact, sections, done }: { contact?: ContactDetailView; sections: string[]; done: (id: string) => void }) {
  const [email, setEmail] = useState(contact?.email ?? "");
  const [phone, setPhone] = useState(contact?.phone ?? "");
  const [firstName, setFirstName] = useState(contact?.firstName ?? "");
  const [lastName, setLastName] = useState(contact?.lastName ?? "");
  const [section, setSection] = useState(contact?.section ?? "");
  const [tags, setTags] = useState(contact?.tags.join(", ") ?? "");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const { pending, run } = useSubmit();
  const sectionsId = useId();
  const reachable = Boolean(email.trim() || phone.trim());

  async function submit(event: FormEvent) {
    event.preventDefault();
    const badEmail = email.trim() !== "" && !emailSchema.safeParse(email).success;
    const badPhone = phone.trim() !== "" && !typedPhoneSchema.safeParse(phone).success;
    setEmailError(badEmail ? "Enter a valid email address." : null);
    setPhoneError(badPhone ? PHONE_ERROR : null);
    if (badEmail || badPhone) {
      showError(badEmail ? "Enter a valid email address." : PHONE_ERROR);
      return;
    }
    const input = {
      email: email.trim() || null,
      phone: phone.trim() || null,
      firstName: firstName.trim() || null,
      lastName: lastName.trim() || null,
      section: section.trim() || null,
      tags: splitTags(tags),
    };
    let id = contact?.id ?? "";
    await run(
      async () => {
        if (contact) await updateContactDetailsFn({ data: { id: contact.id, contact: input } });
        else id = (await createContactFn({ data: { contact: input } })).id;
      },
      contact ? "Could not update this contact." : "Could not add this contact.",
      { success: contact ? "Contact updated" : "Contact added", after: () => done(id) },
    );
  }

  return (
    <FormBody onSubmit={submit}>
      {contact?.email ? (
        <FixedField label="Email" value={contact.email} hint="Unsubscribes are kept by address, so it can't be changed." />
      ) : (
        <TextField
          id="contact-email"
          label="Email"
          type="email"
          autoFocus
          value={email}
          error={emailError}
          onClearError={() => setEmailError(null)}
          onChange={(e) => setEmail(e.target.value)}
        />
      )}
      <TextField
        id="contact-phone"
        label="Phone"
        hint={PHONE_HINT}
        type="tel"
        value={phone}
        error={phoneError}
        onClearError={() => setPhoneError(null)}
        onChange={(e) => setPhone(e.target.value)}
      />
      <div className="grid grid-cols-2 gap-3">
        <TextField id="contact-first" label="First name" maxLength={NAME_MAX} value={firstName} onChange={(e) => setFirstName(e.target.value)} />
        <TextField id="contact-last" label="Last name" maxLength={NAME_MAX} value={lastName} onChange={(e) => setLastName(e.target.value)} />
      </div>
      <TextField
        id="contact-section"
        label="Section"
        hint="Type a new name to create a section."
        list={sectionsId}
        maxLength={LABEL_MAX}
        value={section}
        onChange={(e) => setSection(e.target.value)}
      />
      <datalist id={sectionsId}>
        {sections.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <TextField id="contact-tags" label="Tags" hint="Separate tags with commas." value={tags} onChange={(e) => setTags(e.target.value)} />
      <FormActions
        cancel
        submitLabel={contact ? "Save contact" : "Add contact"}
        pending={pending}
        pendingLabel={contact ? "Saving…" : "Adding…"}
        disabled={!reachable}
        disabledReason="Enter an email or a phone number first."
      />
    </FormBody>
  );
}
