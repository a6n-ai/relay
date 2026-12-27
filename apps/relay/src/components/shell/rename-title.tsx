import { toast } from "@foundry/ui/admin/toast";
import { useRef, useState } from "react";
import { errorText } from "../lib/error-text";

/** A page title that becomes a field when clicked. Enter or leaving the field saves, Escape keeps the old name. */
export function RenameTitle({ name, maxLength, onRename }: { name: string; maxLength: number; onRename: (name: string) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  // Shown while the new name is saved and the page data catches up.
  const [saving, setSaving] = useState<string | null>(null);
  const cancelled = useRef(false);

  async function save(next: string) {
    setEditing(false);
    if (cancelled.current || !next || next === name) return;
    setSaving(next);
    try {
      await onRename(next);
    } catch (err) {
      toast.error(errorText(err, "Could not rename this."));
    } finally {
      setSaving(null);
    }
  }

  if (!editing) {
    return (
      <button
        type="button"
        title="Rename"
        className="hover:bg-accent focus-visible:ring-ring max-w-64 truncate rounded-md px-1.5 py-0.5 outline-none focus-visible:ring-2"
        onClick={() => {
          cancelled.current = false;
          setEditing(true);
        }}
      >
        {saving ?? name}
      </button>
    );
  }
  return (
    <input
      aria-label="Name"
      autoFocus
      defaultValue={name}
      maxLength={maxLength}
      className="border-input bg-background focus-visible:ring-ring w-56 rounded-md border px-1.5 py-0.5 outline-none focus-visible:ring-2"
      onFocus={(e) => e.currentTarget.select()}
      onBlur={(e) => void save(e.currentTarget.value.trim())}
      onKeyDown={(e) => {
        if (e.key === "Escape") cancelled.current = true;
        if (e.key === "Escape" || e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
}
