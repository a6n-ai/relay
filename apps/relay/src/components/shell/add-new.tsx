import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { useNavigate, useRouteContext } from "@tanstack/react-router";
import { createItems } from "./nav";
import { withNew } from "./scope";
import { isSuspended } from "../../shared/limits";

export function AddNewMenu() {
  const { shell } = useRouteContext({ from: "/_app" });
  const navigate = useNavigate();
  const allowed = createItems(shell.active?.grants ?? [], isSuspended(shell.active?.status));
  const items = allowed.filter((c) => c.menu !== false);
  if (items.length === 0) return null;
  return (
    <DropdownMenu
      button={{ label: "Add New" }}
      items={items.map((c) => ({ label: c.label, onClick: () => void navigate({ to: c.to, search: (prev: Record<string, unknown>) => withNew(prev, c.new) } as never) }))}
    />
  );
}
