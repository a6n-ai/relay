import { Badge } from "@astryxdesign/core/Badge";
import { NavHeadingMenu, NavHeadingMenuItem } from "@astryxdesign/core/NavMenu";
import { SideNavHeading } from "@astryxdesign/core/SideNav";
import { useRouter } from "@tanstack/react-router";
import Check from "lucide-react/icons/check";
import { isSuspended, type WorkspaceStatus } from "../../shared/limits";
import { type OrgRole } from "../../shared/roles";
import { openSwitch } from "../lib/tab-workspace";
import { RelayStar } from "../relay-mark";

type Active = { id: string; name: string; status: WorkspaceStatus; roles: OrgRole[] };

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function WorkspaceSwitcher({ active, workspaces }: { active: Active | null; workspaces: { id: string; name: string }[] }) {
  const router = useRouter();
  const role = active?.roles[0];

  function switchTo(id: string, name: string) {
    if (id !== active?.id) openSwitch(router, { id, name });
  }

  return (
    <SideNavHeading
      heading="Relay"
      icon={<RelayStar />}
      headingHref="/"
      subheading={active?.name ?? "Choose workspace"}
      headerEndContent={isSuspended(active?.status) ? <Badge variant="warning" label="Suspended" /> : role ? <Badge label={capitalise(role)} /> : undefined}
      menu={
        <NavHeadingMenu>
          {workspaces.map((w) => (
            <NavHeadingMenuItem key={w.id} label={w.name} icon={w.id === active?.id ? <Check className="size-4" /> : undefined} onClick={() => switchTo(w.id, w.name)} />
          ))}
          <NavHeadingMenuItem label="New workspace" href="/workspaces/new" />
          <NavHeadingMenuItem label="Workspace settings" href="/settings" />
        </NavHeadingMenu>
      }
    />
  );
}
