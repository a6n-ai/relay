import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { Textarea } from "@foundry/ui/textarea";
import { Hint } from "../form/text";

export type ContentValue = { subject: string; html: string; text: string };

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
  return (
    <>
      <Label htmlFor="content-subject">Subject</Label>
      <Input
        id="content-subject"
        value={value.subject}
        disabled={disabled}
        onChange={(e) => onChange({ ...value, subject: e.target.value })}
      />
      <Label htmlFor="content-html">HTML</Label>
      <Textarea
        id="content-html"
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
      <Hint size="xs">
        Merge fields: {"{{contact.name}}"}, {"{{contact.first_name}}"}, {"{{contact.email}}"}, {"{{unsubscribe_url}}"},{" "}
        {"{{postal_address}}"}
        {dataFields ? <>, {"{{data.<key>}}"}</> : null}
      </Hint>
    </>
  );
}
