import { Button } from "@foundry/ui/admin/button";
import { Columns2Icon, Maximize2Icon } from "lucide-react";
import type { MailLayout } from "./mail-view-pref";

// A page-level control, like Gmail's split-pane switch: it sits in the page header, away from the list's own search and filters.
export function LayoutToggle({ layout, onChange }: { layout: MailLayout; onChange: (layout: MailLayout) => void }) {
  const Icon = layout === "full" ? Columns2Icon : Maximize2Icon;
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={layout === "full" ? "Show the open item beside the list" : "Open the list on a full page"}
      className="max-[699px]:hidden"
      onClick={() => onChange(layout === "full" ? "split" : "full")}
    >
      <Icon className="size-4" aria-hidden />
    </Button>
  );
}
