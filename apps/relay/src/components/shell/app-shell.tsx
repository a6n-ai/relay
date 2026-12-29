import { useAppShellMobile } from "@astryxdesign/core/AppShell";
import { AppShell as Frame } from "@astryxdesign/core/AppShell";
import { Divider } from "@astryxdesign/core/Divider";
import { SideNav, SideNavCollapseButton, SideNavItem, SideNavSection, useSideNavCollapse } from "@astryxdesign/core/SideNav";
import { useLocation, useRouter, useSearch } from "@tanstack/react-router";
import { Fragment, type ReactNode, useEffect } from "react";
import { useMailRail } from "../mail/use-mail-rail";
import { activeNav, type NavGroup, sectionTabs, visibleNav } from "./nav";
import { usePageOf } from "./page-data";
import { navSearch } from "./scope";
import { UserMenu } from "./user-menu";
import { SuspendedBanner } from "./suspended-banner";
import { BrandHeading, WorkspaceSwitcher } from "./workspace-switcher";
import { type Shell } from "../../shared/views";
import { isSuspended } from "../../shared/limits";

type Active = { item: string; child?: string } | null;

// The href of a nav target, keeping the app in view.
function useNavHref() {
  const router = useRouter();
  const appId = (useSearch({ strict: false }) as { appId?: string }).appId;
  const pageOf = usePageOf();
  return (to: string, search?: object, params?: object) => router.buildLocation({ to, params, search: navSearch(to as never, search as never, appId, pageOf) } as never).href;
}

function CloseOnNavigate() {
  const { closeMobileNav } = useAppShellMobile();
  const href = useLocation({ select: (l) => l.href });
  useEffect(() => closeMobileNav(), [href]);
  return null;
}

const SECTION: Record<NavGroup["id"], string> = { work: "Work", setup: "Set up", platform: "Platform" };

// Astryx's side nav: every top item stays put, and the one you are in opens to show its pages.
function Groups({ groups, active, grants }: { groups: NavGroup[]; active: Active; grants: Parameters<typeof sectionTabs>[0] }) {
  const hrefOf = useNavHref();
  const { pathname, search } = useLocation();
  const pageOf = usePageOf();
  const { addressId, appId } = search as { addressId?: string; appId?: string };
  const rail = useMailRail(active?.item === "messages", appId);
  return (
    <>
      {groups.map((group, index) => (
        <Fragment key={group.id}>
        {index ? <Divider /> : null}
        <SideNavSection title={SECTION[group.id]}>
          {group.items.map((item) => {
            const first = item.children?.[0] ?? item;
            const open = active?.item === item.id;
            const href = hrefOf(first.to, first.search);
            if (!item.children) return <SideNavItem key={item.id} label={item.label} icon={item.icon} isSelected={open} href={href} />;
            const current = open ? sectionTabs(grants, pathname, search as Record<string, unknown>, pageOf)?.active : undefined;
            return (
              // The key re-reads the default, so a section opens when you move into it.
              <SideNavItem key={`${item.id}-${open}`} label={item.label} icon={item.icon} href={href} collapsible={{ defaultIsCollapsed: !open }}>
                {item.children.map((child) => (
                  <SideNavItem
                    key={child.id}
                    label={child.label}
                    isSelected={open && (current ?? active?.child) === child.id}
                    href={hrefOf(child.to, child.to === "/mail" && addressId ? { ...child.search, addressId } : child.search)}
                    endContent={child.id === "inbox" && rail && rail.unread > 0 ? rail.unread : undefined}
                  />
                ))}
              </SideNavItem>
            );
          })}
        </SideNavSection>
        </Fragment>
      ))}
    </>
  );
}

// The account and the collapse arrow share the bottom row; the icon rail stacks them.
function Account({ email, name }: { email: string; name: string }) {
  const { isCollapsed } = useSideNavCollapse();
  return (
    <div className="grid gap-2">
      <Divider />
      <div className={isCollapsed ? "grid justify-items-center gap-2" : "flex min-w-0 items-center justify-between gap-2 [&>div:first-child]:min-w-0"}>
        <UserMenu email={email} name={name} />
        <SideNavCollapseButton />
      </div>
    </div>
  );
}

export function AppShell({ shell, find, children }: { shell: Shell; find?: ReactNode; children: ReactNode }) {
  const { pathname, search } = useLocation();
  const pageOf = usePageOf();
  const grants = shell.active?.grants ?? [];
  const groups = visibleNav(grants, shell.platformAdmin, shell.active !== null, pageOf);
  const active = activeNav(pathname, search as Record<string, unknown>);
  return (
    <Frame
      contentPadding={0}
      sideNav={
        <SideNav
          collapsible={{ hasButton: false }}
          resizable={{ autoSaveId: "relay-side-nav", minWidth: 220, maxWidth: 360 }}
          header={<BrandHeading active={shell.active} />}
          topContent={
            <div className="grid gap-2">
              <WorkspaceSwitcher active={shell.active} workspaces={shell.workspaces} />
              {find}
              <Divider />
            </div>
          }
          footer={<Account email={shell.user.email} name={shell.user.name} />}
        >
          <Groups groups={groups} active={active} grants={grants} />
        </SideNav>
      }
    >
      {/* Outside the side nav: the drawer mounts its copy on open, and an effect there would shut it at once. */}
      <CloseOnNavigate />
      {isSuspended(shell.active?.status) ? <SuspendedBanner /> : null}
      <div className="grid grid-cols-1 [&>*]:min-w-0">{children}</div>
    </Frame>
  );
}
