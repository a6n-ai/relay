import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { useRouter } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import Ellipsis from "lucide-react/icons/ellipsis";
import type { FileRouteTypes } from "../../routeTree.gen";
import { fillPath } from "../lib/path";

// An action with an icon can also sit in the row as an icon button (see ResourceTable's `quick`).
export type RowAction = {
  label: string;
  onSelect?: () => void;
  to?: FileRouteTypes["to"];
  params?: Record<string, string>;
  search?: Record<string, unknown>;
  destructive?: boolean;
  hidden?: boolean;
  icon?: LucideIcon;
};

export function RowMenu({ actions, label }: { actions: RowAction[]; label: string }) {
  const router = useRouter();
  const visible = actions.filter((a) => !a.hidden);
  if (visible.length === 0) return null;
  const item = (a: RowAction) => ({
    label: a.label,
    variant: a.destructive ? ("destructive" as const) : ("default" as const),
    onClick: () => {
      a.onSelect?.();
      if (a.to) void router.navigate({ to: fillPath(a.to, a.params), search: a.search } as never);
    },
  });
  const normal = visible.filter((a) => !a.destructive);
  const destructive = visible.filter((a) => a.destructive);
  return (
    <DropdownMenu
      hasChevron={false}
      button={{ label, variant: "ghost", isIconOnly: true, icon: <Ellipsis className="size-4" /> }}
      items={[...normal.map(item), ...(normal.length && destructive.length ? [{ type: "divider" as const }] : []), ...destructive.map(item)]}
    />
  );
}
