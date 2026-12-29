import { TableBox } from "../data-table/table-box";
import { EntityList } from "../kit/entity";
import { Children, type ReactNode } from "react";

// A list of entity rows; with no rows, the empty state takes its place. No title when the page title already names it.
export function EntitySection({ title, description, action, empty, children }: { title?: string; description?: string; action?: ReactNode; empty: ReactNode; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-3">
      {title ? (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold">{title}</h2>
            <p className="text-sm text-muted-foreground">{description}</p>
          </div>
          {action}
        </div>
      ) : null}
      {Children.count(children) > 0 ? (
        <EntityList>{children}</EntityList>
      ) : (
        <TableBox>
          <div className="p-6">{typeof empty === "string" ? <p className="py-4 text-center text-sm text-muted-foreground">{empty}</p> : empty}</div>
        </TableBox>
      )}
    </section>
  );
}
