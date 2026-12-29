import { TextArea } from "@astryxdesign/core/TextArea";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Input } from "@foundry/ui/admin/input";
import { Label } from "@foundry/ui/admin/label";
import { useState } from "react";
import { canEditVisually, startsVisual } from "../editor/html";
import { type MergeField, RichEditor } from "../editor/rich-editor";
import { Hint } from "../form/text";

export type ContentValue = { subject: string; html: string; text: string };

const FIELDS: MergeField[] = [
  { label: "Name", token: "{{contact.name}}" },
  { label: "First name", token: "{{contact.first_name}}" },
  { label: "Email", token: "{{contact.email}}" },
  { label: "Unsubscribe link", token: "{{unsubscribe_url}}" },
  { label: "Postal address", token: "{{postal_address}}" },
];

export function ContentFields({
  value,
  onChange,
  dataFields,
  disabled = false,
}: {
  value: ContentValue;
  onChange: (next: ContentValue) => void;
  dataFields: boolean;
  disabled?: boolean;
}) {
  const [mode, setMode] = useState<"write" | "html">(() => (startsVisual(value.html, value.text) ? "write" : "html"));
  const canWrite = canEditVisually(value.html);
  return (
    <>
      <Label htmlFor="content-subject">Subject</Label>
      <Input
        id="content-subject"
        value={value.subject}
        disabled={disabled}
        onChange={(e) => onChange({ ...value, subject: e.target.value })}
      />
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor="content-body">Message</Label>
        <SegmentedControl label="How to edit the message" value={mode} onChange={(next) => setMode(next as "write" | "html")}>
          <SegmentedControlItem value="write" label="Write" isDisabled={disabled || !canWrite} />
          <SegmentedControlItem value="html" label="HTML" isDisabled={disabled} />
        </SegmentedControl>
      </div>
      {mode === "write" ? (
        <>
          <RichEditor
            label="Message"
            placeholder="Write your message"
            initialHtml={value.html}
            fields={FIELDS}
            disabled={disabled}
            onChange={(next) => onChange({ ...value, html: next.empty ? "" : next.html, text: next.empty ? "" : next.text })}
          />
          <Hint size="xs">The plain-text version is made from what you write.</Hint>
        </>
      ) : (
        <>
          {!canWrite ? <Hint size="xs">This message uses layout the writing view can't show, so it stays as HTML.</Hint> : null}
          <TextArea label="Message" isLabelHidden rows={10} value={value.html} isDisabled={disabled} onChange={(html) => onChange({ ...value, html })} />
          <TextArea label="Plain text" rows={6} value={value.text} isDisabled={disabled} onChange={(text) => onChange({ ...value, text })} />
        </>
      )}
      <Hint size="xs">
        Merge fields: {"{{contact.name}}"}, {"{{contact.first_name}}"}, {"{{contact.email}}"}, {"{{unsubscribe_url}}"},{" "}
        {"{{postal_address}}"}
        {dataFields ? <>, {"{{data.<key>}}"}</> : null}
      </Hint>
    </>
  );
}
