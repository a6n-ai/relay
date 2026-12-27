import { Fieldset, FieldsetContent, FieldsetFooter } from "@foundry/ui/admin/fieldset";
import { type FormEvent, useState } from "react";
import { FormActions } from "../form/form-parts";
import { TextField } from "../form/text-field";

type Props = {
  domain: string;
  inUse: string | null;
  name: string;
  error: string | null;
  onCancel: () => void;
  onChoose: (name: string) => Promise<void>;
};

export function BounceNameForm({ domain, inUse, name, error, onCancel, onChoose }: Props) {
  const [value, setValue] = useState(name);
  const [fieldError, setFieldError] = useState(error);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const picked = value.trim().toLowerCase();
    if (`${picked}.${domain}` === inUse) return setFieldError("This name is already in use. Choose another.");
    setPending(true);
    await onChoose(picked);
    setPending(false);
  }

  return (
    <form onSubmit={submit} className="max-w-2xl min-w-0">
      <Fieldset>
        <FieldsetContent>
          <TextField
            id="bounce-name"
            label="Name"
            suffix={`.${domain}`}
            error={fieldError}
            onClearError={() => setFieldError(null)}
            autoFocus
            required
            maxLength={63}
            autoCapitalize="none"
            spellCheck={false}
            placeholder="bounces"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </FieldsetContent>
        <FieldsetFooter>
          <div className="grid w-full gap-2">
            <FormActions onCancel={onCancel} submitLabel="Show records" pending={pending} pendingLabel="Loading…" disabled={!value.trim()} disabledReason="Enter a name first." />
          </div>
        </FieldsetFooter>
      </Fieldset>
    </form>
  );
}
