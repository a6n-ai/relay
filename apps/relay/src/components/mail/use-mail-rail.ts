import { useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { fetchMailRail } from "../../console/mail.fns";
import type { MailRailView } from "../../shared/views";

// Refetches after every completed navigation, so counts drop once a conversation is opened and the page's 30-second refresh keeps them current.
export function useMailRail(enabled: boolean, appId?: string): MailRailView | null {
  const router = useRouter();
  const [rail, setRail] = useState<MailRailView | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const load = () =>
      void fetchMailRail({ data: { appId } })
        .then((r) => {
          if (live && r) setRail(r);
        })
        .catch(() => {});
    load();
    const off = router.subscribe("onResolved", load);
    return () => {
      live = false;
      off();
    };
  }, [enabled, appId, router]);
  return enabled ? rail : null;
}
