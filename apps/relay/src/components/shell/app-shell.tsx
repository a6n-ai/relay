import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarSeparator,
  useSidebar,
} from "@foundry/ui/sidebar";
import { Link, useLocation, useMatch, useSearch } from "@tanstack/react-router";
import ChevronLeft from "lucide-react/icons/chevron-left";
import ChevronRight from "lucide-react/icons/chevron-right";
import { Fragment, type ReactNode, useEffect } from "react";
import { MailboxSwitcher } from "../mail/mailbox-switcher";
import { useMailRail } from "../mail/use-mail-rail";
import { activeNav, type NavGroup, type NavItem, sectionTabs, visibleNav } from "./nav";
import { usePageOf } from "./page-data";
import { navSearch } from "./scope";
import { UserMenu } from "./user-menu";
import { SuspendedBanner } from "./suspended-banner";
import { WorkspaceSwitcher } from "./workspace-switcher";
import { type Shell } from "../../shared/views";
import { isSuspended } from "../../shared/limits";

type Active = { item: string; child?: string } | null;

function useAppId() {
  return (useSearch({ strict: false }) as { appId?: string }).appId;
}

// Going back to the menu changes the page behind the drawer, but the reader is still choosing, so the drawer stays open.
let keepOpenAt: string | null = null;
function CloseOnNavigate() {
  const { setOpenMobile } = useSidebar();
  const href = useLocation({ select: (l) => l.href });
  const pathname = useLocation({ select: (l) => l.pathname });
  useEffect(() => {
    const keep = keepOpenAt === pathname;
    keepOpenAt = null;
    if (!keep) setOpenMobile(false);
  }, [href, pathname, setOpenMobile]);
  return null;
}

function LeafItem({ item, active }: { item: NavItem; active: Active }) {
  const current = active?.item === item.id;
  const appId = useAppId();
  const pageOf = usePageOf();
  const first = item.children?.[0] ?? item;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={current}
        tooltip={item.label}
        render={<Link to={first.to} search={navSearch(first.to, first.search, appId, pageOf)} aria-current={current ? "page" : undefined} />}
      >
        <item.icon />
        <span>{item.label}</span>
        {(item.children?.length ?? 0) > 1 ? <ChevronRight aria-hidden className="ml-auto text-muted-foreground group-data-[collapsible=icon]:hidden" /> : null}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

function Groups({ groups, active }: { groups: NavGroup[]; active: Active }) {
  return (
    <>
      {groups.map((group, i) => (
        <Fragment key={group.id}>
          {i > 0 ? <SidebarSeparator /> : null}
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => (
                  <LeafItem key={item.id} item={item} active={active} />
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </Fragment>
      ))}
    </>
  );
}

type Section = NonNullable<ReturnType<typeof sectionTabs>>;

function Drill({ section, title }: { section: Section; title: string }) {
  const { back } = section;
  const appId = useAppId();
  const pageOf = usePageOf();
  const search = useSearch({ strict: false }) as { addressId?: string };
  const rail = useMailRail(section.id === "messages", appId);
  return (
    <SidebarGroup>
      <SidebarGroupContent>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Back to menu"
              render={<Link to={back} search={navSearch(back, undefined, appId, pageOf)} aria-label={`${title}, back to menu`} onClick={() => { keepOpenAt = back; }} />}
            >
              <ChevronLeft />
              <span className="truncate font-medium">{title}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <SidebarSeparator className="mx-0 my-2 w-full" />
        {rail ? (
          <div className="mb-2">
            <MailboxSwitcher rail={rail} addressId={search.addressId} />
          </div>
        ) : null}
        <nav aria-label={`${title} sections`}>
          <SidebarMenu>
            {section.tabs.map((tab) => {
              const current = tab.id === section.active;
              const kept = tab.to === "/mail" && search.addressId ? { ...tab.search, addressId: search.addressId } : tab.search;
              return (
                <Fragment key={tab.id}>
                  {tab.divider ? <SidebarSeparator className="mx-0 my-2 w-full" /> : null}
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      isActive={current}
                      tooltip={tab.label}
                      render={<Link to={tab.to} params={tab.params} search={navSearch(tab.to, kept, appId, pageOf)} aria-current={current ? "page" : undefined} />}
                    >
                      <tab.icon />
                      <span>{tab.label}</span>
                    </SidebarMenuButton>
                    {tab.id === "inbox" && rail && rail.unread > 0 ? <SidebarMenuBadge>{rail.unread}</SidebarMenuBadge> : null}
                  </SidebarMenuItem>
                </Fragment>
              );
            })}
          </SidebarMenu>
        </nav>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

export function AppShell({ shell, find, children }: { shell: Shell; find?: ReactNode; children: ReactNode }) {
  const { pathname, search } = useLocation();
  const pageOf = usePageOf();
  const grants = shell.active?.grants ?? [];
  const groups = visibleNav(grants, shell.platformAdmin, shell.active !== null, pageOf);
  const active = activeNav(pathname, search as Record<string, unknown>);
  const openDomain = useMatch({ from: "/_app/domains_/$domainId", shouldThrow: false, select: (m) => (m.loaderData && "domain" in m.loaderData ? m.loaderData.domain : undefined) });
  const settingUp = useMatch({ from: "/_app/domains_/$domainId_/bounce", shouldThrow: false, select: (m) => (m.loaderData && "domain" in m.loaderData ? m.loaderData.domain : undefined) });
  const addingTo = useMatch({ from: "/_app/domains_/addresses/new", shouldThrow: false, select: (m) => m.loaderData?.domains.find((d) => d.id === m.search.domainId) });
  const addressOf = useMatch({ from: "/_app/domains_/addresses/$addressId", shouldThrow: false, select: (m) => m.loaderData?.domain });
  // While an address loads, the domain page it was opened from is still the match, so the sidebar does not jump.
  const domain = openDomain || settingUp || addingTo || addressOf;
  const section = shell.active ? sectionTabs(grants, pathname, search as Record<string, unknown>, pageOf, shell.platformAdmin, domain?.id) : null;
  const appName = shell.apps.find((a) => a.id === section?.tabs[0].params?.appId)?.name;
  return (
    <SidebarProvider>
      <CloseOnNavigate />
      <Sidebar collapsible="icon" variant="inset">
        <SidebarHeader>
          <WorkspaceSwitcher active={shell.active} workspaces={shell.workspaces} />
          {find}
        </SidebarHeader>
        <SidebarContent className="overflow-x-hidden">
          {section ? (
            <Drill section={section} title={section.title ?? (section.back === "/domains" ? (domain?.domain ?? "Domain") : (appName ?? "App"))} />
          ) : (
            <Groups groups={groups} active={active} />
          )}
        </SidebarContent>
        <SidebarFooter>
          <UserMenu email={shell.user.email} name={shell.user.name} />
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      <SidebarInset>
        {isSuspended(shell.active?.status) ? <SuspendedBanner /> : null}
        <div
          className={
            pageOf(pathname)?.wide
              ? "grid grid-cols-1 [&>*]:min-w-0"
              : "grid grid-cols-[minmax(0,1fr)_minmax(0,72rem)_minmax(0,1fr)] [&>:not(header)]:col-start-2 [&>:not(header)]:min-w-0 [&>header]:col-span-full [&>[inert]>:not(header)]:col-start-2 [&>[inert]>:not(header)]:min-w-0 [&>[inert]>header]:col-span-full"
          }
        >
          {children}
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
