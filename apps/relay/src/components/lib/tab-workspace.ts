import type { AnyRouter } from "@tanstack/react-router";
import { afterSwitch } from "./path";

type Named = { id: string; name: string };

// The session holds one active workspace for every tab, so a switch in one tab has to reach the others.
const channel = typeof BroadcastChannel === "undefined" || typeof window === "undefined" ? null : new BroadcastChannel("relay:workspace");

// The workspace this tab is showing. The server refuses a write from a tab that shows another workspace than the active one.
let shown: string | undefined;
export const shownWorkspace = () => shown;
export const forgetShownWorkspace = () => {
  shown = undefined;
};

export const tellOtherTabs = (workspace: Named) => channel?.postMessage(workspace);

/** Opens the switching page. `follow` is for a tab catching up with a switch that already happened, so it changes nothing on the server. */
export function openSwitch(router: AnyRouter, { id, name }: Named, { follow = false } = {}): void {
  const { location, matches } = router.state;
  // Search filters can hold ids from the old workspace, so only the path is kept.
  const to = afterSwitch(location.pathname, matches.at(-1)?.params ?? {});
  void router.navigate({ to: "/switching", replace: true, state: { switchTo: { id, name, to, from: location.href, follow } } });
}

/** Keeps this tab on the active workspace. Returns the cleanup. */
export function followWorkspace(router: AnyRouter, active: Named | null): () => void {
  if (active) {
    shown ??= active.id;
    // A tab that slept through the message learns of the switch from its next session check.
    if (active.id !== shown) openSwitch(router, active, { follow: true });
  }
  const onSwitch = (e: MessageEvent<Named>) => {
    if (e.data.id !== shown) openSwitch(router, e.data, { follow: true });
  };
  channel?.addEventListener("message", onSwitch);
  return () => channel?.removeEventListener("message", onSwitch);
}
