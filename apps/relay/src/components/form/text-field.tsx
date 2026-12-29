import { NAME_MAX } from "../../shared/limits";
import type { ComponentProps, ReactNode } from "react";
import { InputGroup, InputGroupText } from "@astryxdesign/core/InputGroup";
import { TextInput } from "@astryxdesign/core/TextInput";

type TextFieldProps = Omit<ComponentProps<"input">, "id" | "prefix" | "size"> & {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  hideLabel?: boolean;
  prefix?: ReactNode;
  suffix?: ReactNode;
  wide?: boolean; // URLs, subjects and other long text take the whole column
  onClearError?: () => void;
};

export function TextField({ id, label, hint, error, hideLabel, prefix, suffix, onClearError, onChange, wide, value, disabled, readOnly, required, autoFocus, name, type, ...input }: TextFieldProps) {
  const text = String(label);
  const shared = {
    // maxLength, inputMode and the other native attributes go through to the input.
    ...(input as object),
    id,
    type: type as "text",
    label: text,
    isLabelHidden: hideLabel,
    description: hint as string | undefined,
    status: error ? { type: "error" as const, message: error } : undefined,
    value: String(value ?? ""),
    onChange: (_value: string, e: Parameters<NonNullable<typeof onChange>>[0]) => {
      if (error) onClearError?.();
      onChange?.(e);
    },
    isDisabled: disabled,
    isReadOnly: readOnly,
    isRequired: required,
    hasAutoFocus: autoFocus,
    htmlName: name,
  };
  return (
    <div className={wide ? undefined : "max-w-96"}>
      {prefix || suffix ? (
        <InputGroup label={text} isLabelHidden={hideLabel} description={hint as string | undefined} status={shared.status}>
          {prefix ? <InputGroupText>{prefix}</InputGroupText> : null}
          <TextInput {...shared} />
          {suffix ? <InputGroupText>{suffix}</InputGroupText> : null}
        </InputGroup>
      ) : (
        <TextInput {...shared} width="100%" />
      )}
    </div>
  );
}

// The "Name" field of every create and rename form: required, capped at the shared limit unless a form has its own.
export function NameField({ required = true, maxLength = NAME_MAX, ...props }: Omit<TextFieldProps, "label">) {
  return <TextField label="Name" required={required} maxLength={maxLength} {...props} />;
}
