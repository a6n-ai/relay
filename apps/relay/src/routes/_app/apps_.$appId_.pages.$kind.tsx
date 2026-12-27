import { createFileRoute, notFound, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { useCan } from "../../components/lib/use-can";
import { PageDenied } from "../../components/page/page-denied";
import { FormSkeleton } from "../../components/page/page-skeleton";
import { PageEditorScreen } from "../../components/pages/page-editor-screen";
import type { Crumb } from "../../components/shell/page-header";
import { openPageFn } from "../../console/pages.fns";
import { PAGE_KINDS, PAGE_LABEL } from "../../shared/pages";
import { appName } from "../../shared/scope";

export const Route = createFileRoute("/_app/apps_/$appId_/pages/$kind")({
  loader: ({ params }) => {
    const kind = PAGE_KINDS.find((k) => k === params.kind);
    if (!kind) throw notFound();
    return openPageFn({ data: { appId: params.appId, kind } });
  },
  // The editor starts from this data and saves against its revision, so an earlier copy must never be shown first.
  gcTime: 0,
  preload: false,
  pendingComponent: () => <FormSkeleton crumbs={[{ label: "Apps", to: "/apps" }, { label: "Page" }]} fields={4} />,
  component: AppPageEditor,
});

function AppPageEditor() {
  const page = Route.useLoaderData();
  const { appId } = Route.useParams();
  const { shell } = Route.useRouteContext();
  const canWrite = useCan({ campaign: ["write"] });
  const router = useRouter();
  const [reloads, setReloads] = useState(0);
  const [outdated, setOutdated] = useState<typeof page | null>(null);
  // Restart the editor only once the new data is here; the old data would bring the old revision back.
  if (outdated && page !== outdated) {
    setOutdated(null);
    setReloads(reloads + 1);
  }
  const crumbs: Crumb[] = [
    { label: "Apps", to: "/apps" },
    { label: appName(shell.apps, appId, "App"), to: "/apps/$appId", params: { appId } },
    { label: "Settings", to: "/apps/$appId/settings", params: { appId }, search: { tab: "pages" } },
    { label: page ? PAGE_LABEL[page.kind] : "Page" },
  ];
  if (!page) return <PageDenied crumbs={crumbs} />;
  const reload = () => {
    setOutdated(page);
    void router.invalidate();
  };
  return <PageEditorScreen key={`${page.kind}:${reloads}`} appId={appId} opened={page} crumbs={crumbs} canWrite={canWrite} onReload={reload} />;
}
