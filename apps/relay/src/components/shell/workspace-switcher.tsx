import { Badge } from "@astryxdesign/core/Badge";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { SideNavHeading, useSideNavCollapse } from "@astryxdesign/core/SideNav";
import { useRouter } from "@tanstack/react-router";
import Building from "lucide-react/icons/building-2";
import Check from "lucide-react/icons/check";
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

// Opens on click. Astryx's heading menu opens on hover, so the picker is a button of its own.
export function WorkspaceSwitcher({ active, workspaces }: { active: Active | null; workspaces: { id: string; name: string }[] }) {
  const router = useRouter();
  const { isCollapsed } = useSideNavCollapse();
  const name = active?.name ?? "Choose workspace";

  function switchTo(id: string, workspace: string) {
    if (id !== active?.id) openSwitch(router, { id, name: workspace });
  }

  return (
    <DropdownMenu
      hasChevron={!isCollapsed}
      button={
        isCollapsed
          ? { label: "Workspace", variant: "ghost", isIconOnly: true, icon: <Building className="size-4" /> }
          : { label: "Workspace", variant: "secondary", icon: <Building className="size-4" />, children: name }
      }
      items={[
        ...workspaces.map((w) => ({ label: w.name, endContent: w.id === active?.id ? <Check className="size-4" /> : undefined, onClick: () => switchTo(w.id, w.name) })),
        { type: "divider" as const },
        { label: "New workspace", href: "/workspaces/new" },
        { label: "Workspace settings", href: "/settings" },
      ]}
    />
  );
}
