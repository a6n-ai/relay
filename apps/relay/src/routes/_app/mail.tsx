import { Skeleton } from "../../components/kit/skeleton";
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { useCallback, useState } from "react";
import { ConversationView } from "../../components/mail/conversation-view";
import { type MailSearch, mailListDeps, parseMailSearch } from "../../components/mail/mail-search";
import { useMailLayout, useMailView } from "../../components/mail/mail-view-pref";
import { CampaignMail } from "../../components/mail/campaign-mail";
import { LayoutToggle } from "../../components/mail/layout-toggle";
import { useMailRail } from "../../components/mail/use-mail-rail";
import { ThreadList } from "../../components/mail/thread-list";
import { useOpenThread } from "../../components/mail/use-open-thread";
import { shellCache } from "../../components/lib/shell-cache";
import { useLive } from "../../components/lib/use-live";
import { PageDenied } from "../../components/page/page-denied";
import { PageHeader } from "../../components/shell/page-header";
import { fetchMailMessageImages, fetchThread, fetchThreads } from "../../console/mail.fns";

export const Route = createFileRoute("/_app/mail")({
  staticData: { title: "Mail", copy: "Conversations with your contacts.", scoped: "all", wide: true },
  validateSearch: (raw: Record<string, unknown>): MailSearch => parseMailSearch(raw),
  staleTime: 15_000,
  // Changing a filter (Inbox, Sent, Unread) keeps the current list on screen until the new one arrives; only a slow load shows the skeleton.
  pendingMs: 1200,
  loaderDeps: ({ search }) => mailListDeps(search),
  // The open conversation is read from the location, not the deps: choosing another one leaves this loader alone. The page fetches it (below); the first load and every refresh still bring it along.
  loader: async ({ deps, location }) => {
    const open = parseMailSearch(location.search as Record<string, unknown>).thread;
    const [list, detail] = await Promise.all([
      fetchThreads({ data: { tab: deps.tab, appId: deps.appId, addressId: deps.addressId, cursor: deps.cursor } }),
      open ? fetchThread({ data: { threadId: open } }) : Promise.resolve(null),
    ]);
    if (!list) return null;
    return { list, detail, detailFor: open ?? null };
  },
  pendingComponent: MailSkeleton,
  component: MailPage,
});

function MailSkeleton() {
  return (
    <>
      <PageHeader showTitle={false} />
      <div
        role="status"
        aria-label="Loading"
        className="grid h-[calc(100dvh-3.6rem)] min-h-[28rem] grid-cols-1 md:h-[calc(100dvh-4.6rem)] min-[700px]:grid-cols-[21rem_minmax(0,1fr)]"
      >
        <div className="grid content-start gap-3 border-r border-border p-3">
          <Skeleton className="h-6 w-20" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-8 w-full" />
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
        <div className="hidden p-5 min-[700px]:grid min-[700px]:content-start min-[700px]:gap-4">
          <Skeleton className="h-10 w-2/3" />
          <Skeleton className="h-24 w-3/4" />
          <Skeleton className="ml-auto h-20 w-2/3" />
        </div>
      </div>
    </>
  );
}

function MailPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const { shell } = Route.useRouteContext();
  const navigate = useNavigate({ from: "/mail" });
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [mode, setMode] = useMailView();
  const [layout, setLayout] = useMailLayout();
  const opened = useOpenThread(search.thread, data);
  const rail = useMailRail(true, search.appId);

  const reload = useCallback(() => {
    shellCache.keepOnce();
    return router.invalidate();
  }, [router]);
  const listsCampaigns = search.tab === "sent" || search.tab === "campaigns";
  useLive("mail", reload, (what) => what === "mail" || listsCampaigns);

  if (!data) {
    return <PageDenied />;
  }

  const { list } = data;
  const detail = opened ?? null;
  const loading = opened === undefined;
  const missing = Boolean(detail && "missing" in detail);
  const thread = detail && "thread" in detail ? detail.thread : null;
  const loadedAt = detail && "thread" in detail ? detail.thread.loadedAt : list.loadedAt;

  return (
    <>
      <PageHeader showTitle={false} actions={<LayoutToggle layout={layout} onChange={setLayout} />} />
      <div
        data-layout={layout}
        className="group/mail grid h-[calc(100dvh-3.6rem)] min-h-[28rem] grid-cols-1 overflow-hidden md:h-[calc(100dvh-4.6rem)] min-[700px]:grid-cols-[21rem_minmax(0,1fr)] data-[layout=full]:min-[700px]:grid-cols-1"
      >
        <ThreadList
          rows={list.rows}
          campaigns={list.campaigns}
          nextCursor={list.nextCursor}
          unreadCount={list.unreadCount}
          restricted={list.restricted}
          loadedAt={list.loadedAt}
          search={search}
          query={query}
          rail={rail}
          onQueryChange={setQuery}
          onTabChange={(tab) =>
            void navigate({
              search: (prev) => ({ ...prev, tab, cursor: undefined }),
              replace: true,
            })
          }
        />
        {search.tab === "campaigns" ? (
          <CampaignMail search={search} />
        ) : (
        <ConversationView
          key={thread?.threadId ?? (loading ? `loading-${search.thread}` : missing ? "missing" : "empty")}
          thread={thread}
          loading={loading}
          missing={missing}
          loadedAt={loadedAt}
          currentUserId={shell.user.id}
          search={search}
          mode={mode}
          onModeChange={setMode}
          onLoadImages={async (messageId) => {
            const res = await fetchMailMessageImages({ data: { id: messageId } });
            if (!res || "missing" in res) return null;
            return res;
          }}
        />
        )}
      </div>
    </>
  );
}
