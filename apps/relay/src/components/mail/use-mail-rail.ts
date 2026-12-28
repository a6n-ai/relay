import { useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { fetchMailRail } from "../../console/mail.fns";
import type { MailRailView } from "../../shared/views";

// The sidebar and the list header both ask for the rail; callers within one second share a single request.
const recent = new Map<string, { at: number; pending: Promise<MailRailView | null> }>();
function loadRail(appId?: string): Promise<MailRailView | null> {
  const key = appId ?? "";
  const hit = recent.get(key);
  if (hit && Date.now() - hit.at < 1000) return hit.pending;
  const pending: Promise<MailRailView | null> = fetchMailRail({ data: { appId } })
    .then((rail) => {
      // An answer that arrives after a workspace switch or sign-out belongs to the old session.
      if (rail && recent.get(key)?.pending === pending) last.set(key, rail);
      return rail;
    })
    .catch(() => null);
  recent.set(key, { at: Date.now(), pending });
  return pending;
}
// The last rail per app is kept in the browser, so the mailbox menu opens at once and the fresh counts replace it a moment later.
const last = new Map<string, MailRailView>();
export function clearMailRail() {
  recent.clear();
  last.clear();
}
// Refetches after every completed navigation, so counts drop once a conversation is opened and the live mail page keeps them current.
export function useMailRail(enabled: boolean, appId?: string): MailRailView | null {
  const router = useRouter();
  const [rail, setRail] = useState<MailRailView | null>(() => last.get(appId ?? "") ?? null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const load = () =>
      void loadRail(appId).then((r) => {
        if (r && live) setRail(r);
      });
    load();
    const off = router.subscribe("onResolved", load);
    return () => {
      live = false;
      off();
    };
  }, [enabled, appId, router]);
  return enabled ? rail : null;
}
