import { type ReactNode, useState } from "react";
import { ChevronsUpDownIcon } from "lucide-react";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@foundry/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@foundry/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@foundry/ui/select";
import { Hint } from "./text";
import { Field, fieldDescribedBy } from "./field";
import { choiceMode, type ChoiceModeName } from "./choice-mode";

export type ChoiceOption = { value: string; label: string; description?: string; disabled?: boolean; badge?: string };

type ControlProps = {
  id: string;
  value: string;
  onChange: (value: string) => void;
  options: ChoiceOption[];
  mode: ChoiceModeName;
  labelledBy?: string;
  describedBy?: string;
  invalid?: boolean;
  autoFocus?: boolean;
};

function OptionText({ option: o }: { option: ChoiceOption }) {
  return (
    <span className="grid min-w-0">
      <span className="flex items-center gap-2 truncate">
        {o.label}
        {o.badge ? <Badge variant="secondary">{o.badge}</Badge> : null}
      </span>
      {o.description ? <Hint as="span" size="xs" className="truncate">{o.description}</Hint> : null}
    </span>
  );
}

function Combobox({ id, value, onChange, options, labelledBy, describedBy, invalid, autoFocus }: ControlProps) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button id={id} autoFocus={autoFocus} variant="outline" role="combobox" aria-labelledby={labelledBy} aria-describedby={describedBy} aria-invalid={invalid || undefined} aria-expanded={open} className="w-full justify-between font-normal" />}>
        <span className="truncate">{current?.label ?? "Select…"}</span>
        <ChevronsUpDownIcon className="text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent className="w-(--anchor-width) p-0">
        <Command>
          <CommandInput placeholder="Search…" />
          <CommandList>
            <CommandEmpty className="empty:hidden">No matches.</CommandEmpty>
            {options.map((o) => (
              <CommandItem
                key={o.value}
                value={o.value}
                label={o.label}
                disabled={o.disabled}
                data-checked={o.value === value}
                onSelect={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
              >
                <OptionText option={o} />
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export function ChoiceControl(props: ControlProps) {
  const { id, value, onChange, options, mode, labelledBy, describedBy, invalid, autoFocus } = props;
  if (mode === "combobox") return <Combobox {...props} />;
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} autoFocus={autoFocus} aria-labelledby={labelledBy} aria-describedby={describedBy} aria-invalid={invalid || undefined} className="w-full">
        <SelectValue placeholder="Select…" />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value} label={o.label} disabled={o.disabled} className={o.description ? "h-auto py-1.5" : undefined}>
            <OptionText option={o} />
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function ChoiceField({
  id,
  label,
  value,
  onChange,
  options,
  people,
  autoFocus,
  hideLabel,
  hint,
  error,
  onClearError,
  wide,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: ChoiceOption[];
  people?: boolean;
  autoFocus?: boolean;
  hideLabel?: boolean;
  hint?: ReactNode;
  error?: string | null;
  onClearError?: () => void;
  wide?: boolean;
}) {
  const mode = choiceMode(options.length, { people });
  return (
    <Field id={id} label={label} hideLabel={hideLabel} hint={hint} error={error} htmlFor={id} className={wide ? undefined : "max-w-96"}>
      <ChoiceControl
        id={id}
        value={value}
        onChange={(v) => {
          if (error) onClearError?.();
          onChange(v);
        }}
        options={options}
        mode={mode}
        labelledBy={`${id}-label`}
        describedBy={fieldDescribedBy(id, hint, error)}
        invalid={!!error}
        autoFocus={autoFocus}
      />
    </Field>
  );
}
