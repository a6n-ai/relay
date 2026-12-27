import { Breadcrumb, BreadcrumbItem } from "@foundry/ui/admin/breadcrumbs";
import { SidebarTrigger } from "@foundry/ui/sidebar";
import { Link, useMatch, useRouteContext } from "@tanstack/react-router";
import { type ReactNode, useEffect } from "react";
import type { FileRouteTypes } from "../../routeTree.gen";
import { PageTitle } from "./page-title";
import { AddNewMenu } from "./add-new";
import { sectionTabs } from "./nav";
import { trimSlash } from "../lib/path";
import { usePageOf } from "./page-data";
import { isAppScoped } from "./scope";
import { ScopeSwitcher } from "./scope-switcher";

export type Crumb = { label: string; to?: FileRouteTypes["to"]; params?: Record<string, string>; search?: Record<string, unknown> };

// Static pages pass no crumbs: the route's `staticData.title` is the crumb and `copy` the description. Detail pages pass crumbs with the record's name.
export function PageHeader({ crumbs, badge, actions, description, showTitle = true, title: ownTitle }: { crumbs?: Crumb[]; badge?: ReactNode; title?: ReactNode; actions?: ReactNode; description?: string; showTitle?: boolean }) {
  // The match this header is rendered in, not the address bar: while the next page loads, this one is still on screen.
  const pathname = useMatch({ strict: false, select: (m) => m.pathname });
  const search = useMatch({ strict: false, select: (m) => m.search as Record<string, unknown> });
  const { shell } = useRouteContext({ from: "/_app" });
  const pageOf = usePageOf();
  const page = pageOf(trimSlash(pathname));
  // A page that passes its own crumbs (a team, a campaign) keeps them; only a tab page takes its crumb from the section.
  const section = crumbs ? null : sectionTabs(shell.active?.grants ?? [], pathname, search, pageOf);
  const own: Crumb[] = section?.title ? [{ label: section.tabs.find((t) => t.id === section.active)?.label ?? "" }] : (crumbs ?? [{ label: page?.title ?? "" }]);
  const title = own.at(-1)?.label;
  const parents: Crumb[] =
    section?.title && section.title !== title ? [{ label: section.title, to: section.tabs[0].to, search: section.tabs[0].search }] : own.slice(0, -1);

  useEffect(() => {
    if (title) document.title = `${title} · Relay`;
  }, [title]);

  return (
    <>
      <header className="border-b">
        <div className="flex h-14 items-center justify-between gap-2 px-3">
          <div className="flex min-w-0 items-center gap-2">
            <SidebarTrigger size="icon" className="md:hidden" />
            {/* A phone has room for the scope and the page; the sections between are in the sidebar. */}
            <Breadcrumb separator="/" className="[&_ol]:flex-nowrap max-sm:[&_li:not(:first-child):not(:nth-last-child(-n+2))]:hidden">
              <BreadcrumbItem key="scope">
                {isAppScoped(pathname, pageOf) ? <ScopeSwitcher /> : <span>{shell.active?.name}</span>}
              </BreadcrumbItem>
              {parents.map((c) => (
                <BreadcrumbItem key={c.label} render={c.to ? <Link to={c.to} params={c.params} search={c.search} /> : undefined}>
                  {c.label}
                </BreadcrumbItem>
              ))}
              {title ? (
                // The active item is a disabled link, so a title that can be clicked goes in a plain one.
                <BreadcrumbItem key="page" active={!ownTitle}>
                  {ownTitle ? <span className="text-foreground font-medium">{ownTitle}</span> : title}
                </BreadcrumbItem>
              ) : null}
            </Breadcrumb>
          </div>
          <div className="flex items-center gap-1">
            {showTitle ? null : actions}
            {/* A page with its own buttons up here shows only those. */}
            {!showTitle && actions ? null : <AddNewMenu />}
          </div>
        </div>
      </header>
      {showTitle && title ? <PageTitle title={title} description={description ?? page?.copy} badge={badge} actions={actions} /> : null}
    </>
  );
}
