import type { ReactNode } from "react";
import { AppFilter } from "../shell/app-filter";

// The list's filter row, the same as the table template's: search, the app, the other filters, then the view switch and view options.
export function Toolbar({ search, filters, view }: { search?: ReactNode; filters?: ReactNode; view?: ReactNode }) {
  // Stays put while the table scrolls under it.
  return (
    <div className="sticky top-0 z-20 mb-4 flex flex-wrap items-center gap-2 border-b border-border bg-background px-4 py-3">
      {search ? <div className="w-full sm:w-60">{search}</div> : null}
      <AppFilter />
      {filters}
      <div className="ml-auto flex items-center gap-2">
        {view}
        {/* The table puts its view options here. */}
        <div data-slot="table-tools" className="contents" />
      </div>
    </div>
  );
}
