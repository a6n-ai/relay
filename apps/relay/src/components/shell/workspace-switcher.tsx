import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Divider } from "@astryxdesign/core/Divider";
import { NavHeadingMenu, NavHeadingMenuItem } from "@astryxdesign/core/NavMenu";
import { Popover } from "@astryxdesign/core/Popover";
import { SideNavHeading, useSideNavCollapse } from "@astryxdesign/core/SideNav";
import { useRouter } from "@tanstack/react-router";
import Building from "lucide-react/icons/building-2";
import Check from "lucide-react/icons/check";
import ChevronsUpDown from "lucide-react/icons/chevrons-up-down";
import Plus from "lucide-react/icons/plus";
import Settings from "lucide-react/icons/settings";
import { useState } from "react";
import { isSuspended, type WorkspaceStatus } from "../../shared/limits";
import { type OrgRole } from "../../shared/roles";
import { openSwitch } from "../lib/tab-workspace";
import { RelayStar } from "../relay-mark";

type Active = { id: string; name: string; status: WorkspaceStatus; roles: OrgRole[] };

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function BrandHeading({ active }: { active: Active | null }) {
  const role = active?.roles[0];
  return (
    <SideNavHeading
      heading="Relay"
      icon={<RelayStar />}
      headingHref="/"
      headerEndContent={isSuspended(active?.status) ? <Badge variant="warning" label="Suspended" /> : role ? <Badge label={capitalise(role)} /> : undefined}
    />
  );
}

// Astryx's heading menu in a popover of its own: on the heading it opens on hover, which got in the way.
export function WorkspaceSwitcher({ active, workspaces }: { active: Active | null; workspaces: { id: string; name: string }[] }) {
  const router = useRouter();
  const { isCollapsed } = useSideNavCollapse();
  const [open, setOpen] = useState(false);
  const name = active?.name ?? "Choose workspace";

  function switchTo(id: string, workspace: string) {
    if (id !== active?.id) openSwitch(router, { id, name: workspace });
  }

  return (
    <Popover
      isOpen={open}
      onOpenChange={setOpen}
      label="Workspaces"
      role="none"
      padding={1}
      hasCloseButton={false}
      content={
        <div onClick={() => setOpen(false)}>
          <NavHeadingMenu aria-label="Workspaces" size="sm" minWidth={228}>
            {workspaces.map((w) => (
              <NavHeadingMenuItem key={w.id} label={w.name} icon={w.id === active?.id ? <Check className="size-4" /> : <Building className="size-4" />} onClick={() => switchTo(w.id, w.name)} />
            ))}
            <Divider />
            <NavHeadingMenuItem label="New workspace" icon={<Plus className="size-4" />} href="/workspaces/new" />
            <NavHeadingMenuItem label="Workspace settings" icon={<Settings className="size-4" />} href="/settings" />
          </NavHeadingMenu>
        </div>
      }
    >
      {isCollapsed ? (
        <Button label="Workspace" variant="ghost" isIconOnly icon={<Building className="size-4" />} />
      ) : (
        <Button label="Workspace" variant="secondary" className="w-full" icon={<Building className="size-4" />} endContent={<ChevronsUpDown className="size-4" />}>
          {name}
        </Button>
      )}
    </Popover>
  );
}
