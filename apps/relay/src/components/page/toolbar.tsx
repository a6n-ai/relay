import { Toolbar as KitToolbar } from "@foundry/ui/admin/toolbar";
import type { ComponentProps } from "react";

// The kit caps the search box; here it takes the rest of the row, with filters, view and actions after it, on a phone too.
// Foundry sizes buttons 44px on phones but not its search box yet, so the search box is raised to match.
export function Toolbar({ search, filters, view, children }: ComponentProps<typeof KitToolbar>) {
  return (
    <KitToolbar
      view={view}
      filters={
        <>
          {search ? <div className="min-w-36 flex-1 sm:min-w-48 pointer-coarse:[&_[data-slot=input-group]]:h-11">{search}</div> : null}
          {filters}
        </>
      }
    >
      {children}
    </KitToolbar>
  );
}
