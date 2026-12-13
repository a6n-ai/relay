import { Switch, SwitchControl } from "@foundry/ui/admin/switch";
import { Input } from "@foundry/ui/admin/input";
import { Label } from "@foundry/ui/admin/label";
import { Textarea } from "@foundry/ui/admin/textarea";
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
        <Switch aria-label="How to edit the message" value={mode} onChange={(next) => setMode(next as "write" | "html")}>
          <SwitchControl value="write" label="Write" disabled={disabled || !canWrite} />
          <SwitchControl value="html" label="HTML" disabled={disabled} />
        </Switch>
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
          <Textarea
            id="content-body"
            rows={10}
            value={value.html}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, html: e.target.value })}
          />
          <Label htmlFor="content-text">Plain text</Label>
          <Textarea
            id="content-text"
            rows={6}
            value={value.text}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, text: e.target.value })}
          />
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
