import { useState, type ReactNode } from "react";
import { cn } from "@foundry/ui/cn";
import { Label } from "@foundry/ui/admin/label";
import { Hint } from "./text";
import { showError } from "@foundry/ui/toast";

export function fieldDescribedBy(id: string, hint?: ReactNode, error?: string | null) {
  return [error ? `${id}-error` : null, hint ? `${id}-hint` : null].filter(Boolean).join(" ") || undefined;
}

export function Field({
  id,
  label,
  hint,
  error,
  htmlFor,
  hideLabel,
  className,
  children,
}: {
  id: string;
  label?: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  htmlFor?: string | null;
  hideLabel?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("grid grid-cols-1 gap-1.5", className)}>
      {label ? (
        <Label id={`${id}-label`} className={hideLabel ? "sr-only" : undefined} htmlFor={htmlFor === null ? undefined : (htmlFor ?? id)}>
          {label}
        </Label>
      ) : null}
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
      {hint ? (
        <Hint id={`${id}-hint`} size="xs">
          {hint}
        </Hint>
      ) : null}
    </div>
  );
}

export function withoutKey<K extends string>(errors: Partial<Record<K, string>>, key: K) {
  if (!(key in errors)) return errors;
  const { [key]: _, ...rest } = errors;
  return rest as Partial<Record<K, string>>;
}

// A form keeps one error per field. Pass `error={errors.name}` and `onClearError={() => clear("name")}` to the field.
export function useFieldErrors<K extends string>() {
  const [errors, setErrors] = useState<Partial<Record<K, string>>>({});
  // The field keeps its note after the toast is gone.
  function set(next: Partial<Record<K, string>>) {
    setErrors(next);
    showError(Object.values(next).find(Boolean) as string | undefined);
  }
  return { errors, set, clear: (key: K) => setErrors((e) => withoutKey(e, key)) };
}
