import { useState } from "react";
import { ChoiceboxGroup, ChoiceboxGroupItem } from "@foundry/ui/admin/choicebox";
import { Button } from "@foundry/ui/admin/button";
import { Textarea } from "@foundry/ui/admin/textarea";
import { CONSENT_LABEL } from "./consent-labels";
import { Field } from "../form/field";
import { type ConsentSource } from "../../shared/views";
import { CONSENT_NOTE_MAX } from "../../shared/limits";

const OPTIONS = (Object.keys(CONSENT_LABEL) as ConsentSource[]).map((s) => ({ value: s, label: CONSENT_LABEL[s] }));

export function ConsentFields({
  idPrefix,
  consent,
  onConsent,
  note,
  onNote,
}: {
  idPrefix: string;
  consent: ConsentSource;
  onConsent: (c: ConsentSource) => void;
  note: string;
  onNote: (n: string) => void;
}) {
  const [noteOpen, setNoteOpen] = useState(note.length > 0);
  return (
    <>
      <ChoiceboxGroup label="How did these people agree to hear from you?" showLabel value={consent} onChange={(v) => onConsent(v as ConsentSource)}>
        {OPTIONS.map((o) => (
          <ChoiceboxGroupItem key={o.value} value={o.value} title={o.label} />
        ))}
      </ChoiceboxGroup>
      {noteOpen ? (
        <Field id={`${idPrefix}-note`} label="Note (optional)" hint="Kept with the segment as your record of where they came from.">
          <Textarea id={`${idPrefix}-note`} aria-describedby={`${idPrefix}-note-hint`} rows={2} maxLength={CONSENT_NOTE_MAX} value={note} onChange={(e) => onNote(e.target.value)} placeholder="Where did these contacts come from?" />
        </Field>
      ) : (
        <div>
          <Button type="button" variant="link" className="px-0" onClick={() => setNoteOpen(true)}>
            Add a note
          </Button>
        </div>
      )}
    </>
  );
}
