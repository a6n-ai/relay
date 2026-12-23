import { Button } from "@foundry/ui/admin/button";
import { Tooltip } from "@foundry/ui/admin/tooltip";
import type { LucideIcon } from "lucide-react";

export type QuickAction = { label: string; icon: LucideIcon; onSelect: () => void };

// The row's common step as an icon: the label is the tooltip and the accessible name.
export function IconAction({ label, icon: Icon, onSelect }: QuickAction) {
  return (
    <Tooltip text={label}>
      <Button type="button" variant="ghost" size="icon" aria-label={label} onClick={onSelect}>
        <Icon className="size-4" aria-hidden />
      </Button>
    </Tooltip>
  );
}
