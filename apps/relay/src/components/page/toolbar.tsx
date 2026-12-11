import { Toolbar as KitToolbar } from "@foundry/ui/admin/toolbar";
import type { ComponentProps } from "react";

// The kit caps the search box; here it takes the whole row, with filters, view and actions after it.
export function Toolbar({ search, filters, view, children }: ComponentProps<typeof KitToolbar>) {
  return (
    <KitToolbar
      view={view}
      filters={
        <>
          {search ? <div className="w-full sm:min-w-48 sm:flex-1">{search}</div> : null}
          {filters}
        </>
      }
    >
      {children}
    </KitToolbar>
  );
}
