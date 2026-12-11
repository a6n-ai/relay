import { Skeleton } from "@foundry/ui/skeleton";
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ConversationView } from "../../components/mail/conversation-view";
import { type MailSearch, parseMailSearch } from "../../components/mail/mail-search";
import { ThreadList } from "../../components/mail/thread-list";
import { PageDenied } from "../../components/page/page-denied";
import { PageHeader } from "../../components/shell/page-header";
import { fetchMailMessageImages, fetchThread, fetchThreads } from "../../console/mail.fns";

const POLL_MS = 30_000;

export const Route = createFileRoute("/_app/mail")({
  staticData: { title: "Mail", copy: "Conversations with your contacts.", scoped: "all" },
  validateSearch: (raw: Record<string, unknown>): MailSearch => parseMailSearch(raw),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const [list, detail] = await Promise.all([
      fetchThreads({ data: { tab: deps.tab, appId: deps.appId, addressId: deps.addressId, cursor: deps.cursor } }),
      deps.thread ? fetchThread({ data: { threadId: deps.thread } }) : Promise.resolve(null),
    ]);
    if (!list) return null;
    return { list, detail };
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

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void router.invalidate();
      }
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [router]);

  if (!data) {
    return <PageDenied />;
  }

  const { list, detail } = data;
  const missing = Boolean(detail && "missing" in detail);
  const thread = detail && "thread" in detail ? detail.thread : null;
  const loadedAt = detail && "thread" in detail ? detail.thread.loadedAt : list.loadedAt;

  return (
    <>
      <PageHeader showTitle={false} />
      <div className="grid h-[calc(100dvh-3.6rem)] min-h-[28rem] grid-cols-1 overflow-hidden md:h-[calc(100dvh-4.6rem)] min-[700px]:grid-cols-[21rem_minmax(0,1fr)]">
        <ThreadList
          rows={list.rows}
          nextCursor={list.nextCursor}
          unreadCount={list.unreadCount}
          restricted={list.restricted}
          loadedAt={list.loadedAt}
          search={search}
          query={query}
          onQueryChange={setQuery}
          onTabChange={(tab) =>
            void navigate({
              search: (prev) => ({ ...prev, tab, cursor: undefined }),
              replace: true,
            })
          }
        />
        <ConversationView
          key={thread?.threadId ?? (missing ? "missing" : "empty")}
          thread={thread}
          missing={missing}
          loadedAt={loadedAt}
          currentUserId={shell.user.id}
          search={search}
          onLoadImages={async (messageId) => {
            const res = await fetchMailMessageImages({ data: { id: messageId } });
            if (!res || "missing" in res) return null;
            return res;
          }}
        />
      </div>
    </>
  );
}
