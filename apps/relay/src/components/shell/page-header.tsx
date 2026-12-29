import { BreadcrumbItem, Breadcrumbs } from "@astryxdesign/core/Breadcrumbs";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { useMatch, useRouteContext, useRouter } from "@tanstack/react-router";
import { type ReactNode, useEffect } from "react";
import type { FileRouteTypes } from "../../routeTree.gen";
import { PageTitle } from "./page-title";
import { AddNewMenu } from "./add-new";
import { navIcon, sectionTabs } from "./nav";
import { trimSlash } from "../lib/path";
import { usePageOf } from "./page-data";

export type Crumb = { label: string; to?: FileRouteTypes["to"]; params?: Record<string, string>; search?: Record<string, unknown> };

// Static pages pass no crumbs: the route's `staticData.title` is the crumb and `copy` the description. Detail pages pass crumbs with the record's name.
export function PageHeader({ crumbs, badge, actions, description, showTitle = true, title: ownTitle }: { crumbs?: Crumb[]; badge?: ReactNode; title?: ReactNode; actions?: ReactNode; description?: string; showTitle?: boolean }) {
  // The match this header is rendered in, not the address bar: while the next page loads, this one is still on screen.
  const pathname = useMatch({ strict: false, select: (m) => m.pathname });
  const search = useMatch({ strict: false, select: (m) => m.search as Record<string, unknown> });
  const { shell } = useRouteContext({ from: "/_app" });
  const pageOf = usePageOf();
  const router = useRouter();
  const page = pageOf(trimSlash(pathname));
  // A page that passes its own crumbs (a team, a campaign) keeps them; only a tab page takes its crumb from the section.
  const section = crumbs ? null : sectionTabs(shell.active?.grants ?? [], pathname, search, pageOf);
  const own: Crumb[] = section?.title ? [{ label: section.tabs.find((t) => t.id === section.active)?.label ?? "" }] : (crumbs ?? [{ label: page?.title ?? "" }]);
  const title = own.at(-1)?.label;
  // A record (one app, one domain) is not a side nav item: its pages are tabs under the title.
  const record = sectionTabs(shell.active?.grants ?? [], pathname, search, pageOf);
  const tabs = record && !record.title ? record : null;
  const parents: Crumb[] =
    section?.title && section.title !== title ? [{ label: section.title, to: section.tabs[0].to, search: section.tabs[0].search }] : own.slice(0, -1);

  const heading = tabs ? (own[1]?.label ?? title) : title;

  useEffect(() => {
    if (title) document.title = `${title} · Relay`;
  }, [title]);

  return (
    <>
      <header className="border-b border-border">
        <div className="flex h-14 items-center justify-between gap-2 px-3">
          <div className="flex min-w-0 items-center gap-2">
            {/* A phone has room for the first crumb and the page; the sections between are in the sidebar. */}
            <Breadcrumbs label="Breadcrumb" className="[&_ol]:flex-nowrap max-sm:[&_li:not(:first-child):not(:nth-last-child(-n+2))]:hidden">
              {parents.map((c) =>
                c.to ? (
                  <BreadcrumbItem key={c.label} href={router.buildLocation({ to: c.to, params: c.params, search: c.search } as never).href}>
                    {c.label}
                  </BreadcrumbItem>
                ) : (
                  <BreadcrumbItem key={c.label}>{c.label}</BreadcrumbItem>
                ),
              )}
              {title ? (
                <BreadcrumbItem key="page" isCurrent={!ownTitle}>
                  {ownTitle ?? title}
                </BreadcrumbItem>
              ) : null}
            </Breadcrumbs>
          </div>
          <div className="flex items-center gap-1">
            {showTitle ? null : actions}
            {/* A page with its own buttons up here shows only those. */}
            {!showTitle && actions ? null : <AddNewMenu />}
          </div>
        </div>
      </header>
      {showTitle && heading ? <PageTitle icon={navIcon(pathname, search)} title={heading} description={description ?? page?.copy} badge={badge} actions={actions} /> : null}
      {tabs ? (
        <nav aria-label="Record sections" className="px-4 pb-4">
          <TabList value={tabs.active} onChange={() => {}} hasDivider overflow="scroll">
            {tabs.tabs.map((tab) => (
              <Tab key={tab.id} value={tab.id} label={tab.label} href={router.buildLocation({ to: tab.to, params: tab.params, search: { ...tab.search, appId: search.appId } } as never).href} />
            ))}
          </TabList>
        </nav>
      ) : null}
    </>
  );
}
