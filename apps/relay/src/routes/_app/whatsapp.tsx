import { Skeleton } from "../../components/kit/skeleton";
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { useCallback } from "react";
import { shellCache } from "../../components/lib/shell-cache";
import { PageDenied } from "../../components/page/page-denied";
import { PageHeader } from "../../components/shell/page-header";
import { CampaignPane } from "../../components/whatsapp/campaign-pane";
import { ConversationList } from "../../components/whatsapp/conversation-list";
import { ConversationPane } from "../../components/whatsapp/conversation-pane";
import { useConversation } from "../../components/whatsapp/use-conversation";
import { useLive } from "../../components/lib/use-live";
import { parseWhatsAppSearch, type WhatsAppSearch } from "../../components/whatsapp/whatsapp-search";
import { fetchWhatsAppCampaigns, fetchWhatsAppList } from "../../console/whatsapp.fns";

const FRAME = "grid h-[calc(100dvh-3.6rem)] min-h-[28rem] grid-cols-1 overflow-hidden md:h-[calc(100dvh-4.6rem)] min-[700px]:grid-cols-[21rem_minmax(0,1fr)]";

export const Route = createFileRoute("/_app/whatsapp")({
  staticData: { title: "WhatsApp", copy: "Conversations with your customers on WhatsApp.", wide: true },
  validateSearch: (raw: Record<string, unknown>): WhatsAppSearch => parseWhatsAppSearch(raw),
  // The open conversation is left out: choosing one must not reload the list.
  loaderDeps: ({ search }) => ({ tab: search.tab, numberId: search.numberId, cursor: search.cursor }),
  pendingMs: 1200,
  loader: ({ deps: { tab, ...page } }) => (tab === "campaigns" ? fetchWhatsAppCampaigns({ data: page }) : fetchWhatsAppList({ data: { tab, ...page } })),
  pendingComponent: WhatsAppSkeleton,
  component: WhatsAppPage,
});

function WhatsAppSkeleton() {
  return (
    <>
      <PageHeader showTitle={false} />
      <div role="status" aria-label="Loading" className={FRAME}>
        <div className="grid content-start gap-3 border-r border-border p-3">
          <Skeleton className="h-6 w-24" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-8 w-full" />
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      </div>
    </>
  );
}

function WhatsAppPage() {
  const list = Route.useLoaderData();
  const search = Route.useSearch();
  const { shell } = Route.useRouteContext();
  const navigate = useNavigate({ from: "/whatsapp" });
  const router = useRouter();
  const { state, reload } = useConversation(search.conversation);

  const reloadList = useCallback(async () => {
    shellCache.keepOnce();
    await router.invalidate();
  }, [router]);
  const refresh = useCallback(async () => {
    await Promise.all([reload(), reloadList()]);
  }, [reload, reloadList]);

  useLive("whatsapp", refresh);

  if (!list) return <PageDenied />;
  if ("missing" in list) return <PageDenied reason="not-found" label="WhatsApp number" />;

  return (
    <>
      <PageHeader showTitle={false} />
      <div className={FRAME}>
        <ConversationList
          list={list}
          search={search}
          onTabChange={(tab) => void navigate({ search: (prev) => ({ ...prev, tab, cursor: undefined, conversation: tab === "campaigns" ? undefined : prev.conversation, campaign: undefined }), replace: true })}
        />
        {"campaigns" in list ? (
          <CampaignPane id={search.campaign} version={list.loadedAt} onClose={() => void navigate({ search: (prev) => ({ ...prev, campaign: undefined }) })} />
        ) : (
        <ConversationPane
          state={state}
          search={search}
          currentUserId={shell.user.id}
          refresh={refresh}
          onClose={() => void navigate({ search: (prev) => ({ ...prev, conversation: undefined }) })}
        />
        )}
      </div>
    </>
  );
}
