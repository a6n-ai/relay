import { type ReactNode } from "react";
import { Selector } from "@astryxdesign/core/Selector";
import { choiceMode, type ChoiceModeName } from "./choice-mode";

export type ChoiceOption = { value: string; label: string; description?: string; disabled?: boolean; badge?: string };

type ControlProps = {
  id: string;
  label: string;
  isLabelHidden?: boolean;
  value: string;
  onChange: (value: string) => void;
  options: ChoiceOption[];
  mode: ChoiceModeName;
  hint?: ReactNode;
  error?: string | null;
};

export function ChoiceControl({ id, label, isLabelHidden, value, onChange, options, mode, hint, error }: ControlProps) {
  return (
    <Selector
      id={id}
      label={label}
      isLabelHidden={isLabelHidden}
      placeholder="Select…"
      hasSearch={mode === "combobox"}
      hasClear={false}
      description={hint as string | undefined}
      status={error ? { type: "error", message: error } : undefined}
      options={options.map((o) => ({ value: o.value, label: o.badge ? `${o.label} (${o.badge})` : o.label, description: o.description, disabled: o.disabled }))}
      value={value || undefined}
      onChange={onChange}
      width="100%"
    />
  );
}

export function ChoiceField({
  id,
  label,
  value,
  onChange,
  options,
  people,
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
  return (
    <div className={wide ? undefined : "max-w-96"}>
      <ChoiceControl
        id={id}
        label={label}
        isLabelHidden={hideLabel}
        value={value}
        onChange={(v) => {
          if (error) onClearError?.();
          onChange(v);
        }}
        options={options}
        mode={choiceMode(options.length, { people })}
        hint={hint}
        error={error}
      />
    </div>
  );
}
