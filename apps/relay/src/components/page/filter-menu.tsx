import { FilterMenu as KitFilterMenu } from "@foundry/ui/admin/filter-menu";
import type { ComponentProps } from "react";

// Relay pages with a cursor and a row offset: a new filter drops both.
export function FilterMenu(props: Omit<ComponentProps<typeof KitFilterMenu>, "reset">) {
  return <KitFilterMenu {...props} reset={["cursor", "offset"]} />;
}
