import { Avatar } from "@foundry/ui/admin/avatar";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { SearchInput } from "@foundry/ui/admin/toolbar";
import { cn } from "@foundry/ui/cn";
import { Badge } from "@foundry/ui/admin/badge";
import { Skeleton } from "@foundry/ui/skeleton";
import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { UsersIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { CustomerConversation } from "../../components/mail/customer-conversation";
import { focusRingInset } from "../../components/lib/focus";
import { str, trimmed } from "../../components/lib/route-search";
import { formatListTime } from "../../components/mail/mail-dates";
import { LayoutToggle } from "../../components/mail/layout-toggle";
import { useMailLayout } from "../../components/mail/mail-view-pref";
import { FilterMenu } from "../../components/page/filter-menu";
import { LoadMore } from "../../components/page/load-more";
import { PageDenied } from "../../components/page/page-denied";
import { PageHeader } from "../../components/shell/page-header";
import { fetchCustomer, fetchCustomers } from "../../console/customers.fns";

type CustomersSearch = { q?: string; cursor?: string; c?: string; section?: string; tag?: string };

export const Route = createFileRoute("/_app/mail_/customers")({
  staticData: { title: "Customers", copy: "One conversation per person.", scoped: "all", wide: true },
  validateSearch: (raw: Record<string, unknown>): CustomersSearch => ({ q: trimmed(raw.q), cursor: str(raw.cursor), c: str(raw.c), section: str(raw.section), tag: str(raw.tag) }),
  staleTime: 15_000,
  pendingMs: 1200,
  loaderDeps: ({ search }) => ({ q: search.q, cursor: search.cursor, section: search.section, tag: search.tag }),
  loader: ({ deps }) => fetchCustomers({ data: { q: deps.q, cursor: deps.cursor, section: deps.section, tag: deps.tag } }),
  pendingComponent: CustomersSkeleton,
  component: CustomersPage,
});

function CustomersSkeleton() {
  return (
    <>
      <PageHeader showTitle={false} />
      <div role="status" aria-label="Loading" className="grid content-start gap-3 p-3 md:max-w-md">
        <Skeleton className="h-9 w-full" />
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-14 w-full" />
        ))}
      </div>
    </>
  );
}

type Detail = Extract<Awaited<ReturnType<typeof fetchCustomer>>, { entries: unknown }>;

function CustomersPage() {
  const list = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/mail/customers" });
  const router = useRouter();
  const [query, setQuery] = useState(search.q ?? "");
  const [detail, setDetail] = useState<{ email: string; data: Detail | null } | null>(null);
  const open = search.c;
  const [version, setVersion] = useState(0);
  const [layout, setLayout] = useMailLayout();

  useEffect(() => {
    if (!open) return;
    let live = true;
    void fetchCustomer({ data: { email: open } }).then((data) => live && setDetail({ email: open, data: data && "entries" in data ? data : null }));
    return () => {
      live = false;
    };
  }, [open, version]);

  useEffect(() => {
    if (query.trim() === (search.q ?? "")) return;
    const id = setTimeout(() => void navigate({ search: (prev) => ({ ...prev, q: query.trim() || undefined, cursor: undefined }), replace: true }), 300);
    return () => clearTimeout(id);
  }, [query, search.q, navigate]);

  if (!list) return <PageDenied crumbs={[{ label: "Mail", to: "/mail" }, { label: "Customers" }]} />;

  const facets = [
    ...(list.labels.sections.length > 0 ? [{ key: "section", label: "Section", options: list.labels.sections.map((x) => ({ value: x, label: x })) }] : []),
    ...(list.labels.tags.length > 0 ? [{ key: "tag", label: "Tag", options: list.labels.tags.map((x) => ({ value: x, label: x })) }] : []),
  ];
  const current = open && detail?.email === open ? detail.data : null;
  return (
    <>
      <PageHeader showTitle={false} actions={<LayoutToggle layout={layout} onChange={setLayout} />} />
      <div
        data-layout={layout}
        className="group/mail grid h-[calc(100dvh-3.6rem)] min-h-[28rem] grid-cols-1 overflow-hidden md:h-[calc(100dvh-4.6rem)] min-[700px]:grid-cols-[21rem_minmax(0,1fr)] data-[layout=full]:min-[700px]:grid-cols-1"
      >
        <aside
          aria-label="Customers"
          className={cn(
            "flex min-h-0 flex-col border-border min-[700px]:border-r group-data-[layout=full]/mail:border-r-0",
            open ? "max-[699px]:hidden group-data-[layout=full]/mail:hidden" : "flex",
          )}
        >
          <div className="grid gap-2.5 border-b border-border p-3">
            <h1 className="text-base font-semibold tracking-tight max-md:sr-only">Customers</h1>
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <SearchInput value={query} onChange={setQuery} placeholder="Search by email" />
              </div>
              {facets.length > 0 ? (
                <FilterMenu
                  facets={facets}
                  value={search}
                  onChange={(next) => void navigate({ search: (prev) => ({ ...prev, section: str(next.section), tag: str(next.tag) }), replace: true })}
                />
              ) : null}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {list.restricted ? (
              <EmptyState icon={UsersIcon} title="Customers are for people who read all mail" description="Ask an owner or admin for access." />
            ) : list.rows.length === 0 ? (
              <EmptyState
                icon={UsersIcon}
                title={search.q || search.section || search.tag ? "No customers match" : "No customers yet"}
                description={search.q || search.section || search.tag ? "Try another search or filter." : "People you send to or hear from show up here."}
              />
            ) : (
              <ul className="divide-y divide-border">
                {list.rows.map((row) => (
                  <li key={row.email}>
                    <Link
                      to="/mail/customers"
                      search={{ ...search, c: row.email }}
                      aria-current={open === row.email ? "true" : undefined}
                      className={cn(focusRingInset, "flex items-start gap-2.5 px-3 py-3 text-left hover:bg-muted/50", open === row.email && "bg-muted")}
                    >
                      <Avatar size={32} username={row.name || row.email} className="mt-0.5 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-sm font-medium">{row.name || row.email}</span>
                          <time dateTime={new Date(row.lastAt).toISOString()} className="shrink-0 text-xs text-muted-foreground tabular-nums">
                            {formatListTime(row.lastAt, list.loadedAt)}
                          </time>
                        </div>
                        <p className="truncate text-sm text-foreground/90">{row.lastSubject || "(no subject)"}</p>
                        <p className="truncate text-xs text-muted-foreground tabular-nums">
                          {row.campaignCount} {row.campaignCount === 1 ? "campaign" : "campaigns"} · {row.messageCount} {row.messageCount === 1 ? "message" : "messages"}
                        </p>
                        {row.section || row.tags.length > 0 ? (
                          <div className="mt-1 flex flex-wrap gap-1.5">
                            {row.section ? <Badge variant="outline">{row.section}</Badge> : null}
                            {row.tags.map((tag) => (
                              <Badge key={tag} variant="outline">{tag}</Badge>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <LoadMore
              hasMore={Boolean(list.nextCursor)}
              to="/mail/customers"
              search={{ q: search.q, section: search.section, tag: search.tag, cursor: list.nextCursor ?? undefined }}
              resetTo={search.cursor ? "/mail/customers" : undefined}
              resetSearch={{ q: search.q, section: search.section, tag: search.tag }}
            />
          </div>
        </aside>
        <CustomerConversation customer={current} loading={Boolean(open) && detail?.email !== open} openEmail={open} backSearch={{ q: search.q, cursor: search.cursor, section: search.section, tag: search.tag }} sections={list.labels.sections} onSaved={() => { setVersion((v) => v + 1); void router.invalidate(); }} loadedAt={list.loadedAt} />
      </div>
    </>
  );
}
