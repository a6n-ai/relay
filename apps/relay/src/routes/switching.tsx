import { showError } from "../components/kit/toast";
import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { authFetch } from "../components/lib/auth-fetch";
import { forgetSession } from "../components/lib/forget-session";
import { tellOtherTabs } from "../components/lib/tab-workspace";
import { SwitchSplash } from "../components/shell/switch-splash";

/** `to` opens in the new workspace; `from` is where to return if the switch fails. `follow`: another tab already switched. */
export type SwitchTo = { id: string; name: string; to: string; from: string; follow?: boolean };

declare module "@tanstack/react-router" {
  interface HistoryState {
    switchTo?: SwitchTo;
  }
}

// A page outside the console, so opening it closes the old workspace's page, its live connection and its state before anything changes.
// The workspace comes from history state, never the URL, so a link cannot switch someone's workspace.
export const Route = createFileRoute("/switching")({
  beforeLoad: ({ location }) => {
    const { switchTo } = location.state;
    if (!switchTo) throw redirect({ to: "/" });
    return { switchTo };
  },
  head: () => ({ meta: [{ title: "Switching workspace · Relay" }] }),
  component: SwitchingPage,
});

function SwitchingPage() {
  const { switchTo } = Route.useRouteContext();
  const router = useRouter();
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      if (!switchTo.follow) {
        const { ok, error } = await authFetch("/organization/set-active", { organizationId: switchTo.id });
        if (!ok) {
          showError(error ?? "Could not switch workspace.");
          return router.navigate({ href: switchTo.from, replace: true });
        }
        tellOtherTabs({ id: switchTo.id, name: switchTo.name });
      }
      forgetSession(router);
      await router.navigate({ href: switchTo.to, replace: true });
    })();
  }, [router, switchTo]);

  return <SwitchSplash name={switchTo.name} />;
}
