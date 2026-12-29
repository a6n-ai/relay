import { IconButton } from "@astryxdesign/core/IconButton";
import { Heading } from "@astryxdesign/core/Text";
import X from "lucide-react/icons/x";
import { type ReactNode } from "react";

export type ListDetail = { title: string; body: ReactNode; onClose: () => void };

// The inspector beside a table: the record's name, a close button, then whatever the list shows about it.
export function DetailPane({ title, body, onClose }: ListDetail) {
  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-4">
      <div className="flex items-start justify-between gap-2">
        <Heading level={2}>{title}</Heading>
        <IconButton label="Close details" variant="ghost" size="sm" icon={<X className="size-4" />} onClick={onClose} />
      </div>
      {body}
    </div>
  );
}
