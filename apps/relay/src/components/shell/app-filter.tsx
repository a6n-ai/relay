import { Selector } from "@astryxdesign/core/Selector";
import { useMatch, useNavigate, useRouteContext } from "@tanstack/react-router";
import { liveApps } from "../../shared/scope";
import { usePageOf } from "./page-data";
import { isAppScoped, pickApp, scopeSearch, showsAllApps } from "./scope";

// Which app a list reads. Lists that can read every app clear back to "All apps"; the rest always have one picked.
export function AppFilter() {
  const { shell } = useRouteContext({ from: "/_app" });
  const pathname = useMatch({ strict: false, select: (m) => m.pathname });
  const appId = useMatch({ strict: false, select: (m) => (m.search as { appId?: string }).appId });
  const pageOf = usePageOf();
  const navigate = useNavigate();
  if (!isAppScoped(pathname, pageOf)) return null;
  const all = showsAllApps(pathname, pageOf);
  const current = pickApp(shell.apps, appId, all);
  const options = liveApps(shell.apps, current).map((a) => ({ value: a.id, label: a.name }));
  const pick = (id: string | null) => void navigate({ to: ".", search: (prev: Record<string, unknown>) => scopeSearch(prev, id ?? undefined) } as never);
  const shared = { label: "App", isLabelHidden: true, size: "sm", options, hasSearch: options.length > 8, renderValue: (o: { label?: string; value: string }) => `App is ${o.label ?? o.value}`, onChange: pick } as const;
  return all ? <Selector {...shared} placeholder="All apps" hasClear value={current ?? null} /> : <Selector {...shared} value={current} />;
}
