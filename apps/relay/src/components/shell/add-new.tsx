import { Button } from "@foundry/ui/admin/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@foundry/ui/dropdown-menu";
import { Link, useRouteContext } from "@tanstack/react-router";
import ChevronDown from "lucide-react/icons/chevron-down";
import { createItems } from "./nav";
import { withNew } from "./scope";
import { isSuspended } from "../../shared/limits";

export function AddNewMenu() {
  const { shell } = useRouteContext({ from: "/_app" });
  const allowed = createItems(shell.active?.grants ?? [], isSuspended(shell.active?.status));
  const items = allowed.filter((c) => c.menu !== false);
  if (items.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" suffix={<ChevronDown aria-hidden />} />}>
        Add New
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        {items.map((c) => (
          <DropdownMenuItem
            key={c.id}
            render={<Link to={c.to} search={(prev) => withNew(prev, c.new)} />}
          >
            {c.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
