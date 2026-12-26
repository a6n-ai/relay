import { useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { fetchThread } from "../../console/mail.fns";
import { shellCache } from "../lib/shell-cache";

export type OpenThread = Awaited<ReturnType<typeof fetchThread>>;

// The route loader brings the open conversation on the first load and on every refresh. Choosing another one fetches only that conversation, so the list beside it is not reloaded.
// null: nothing chosen. undefined: still loading.
export function useOpenThread(
  threadId: string | undefined,
  loaded: { detail: OpenThread | null; detailFor: string | null } | null,
): OpenThread | null | undefined {
  const router = useRouter();
  const [fetched, setFetched] = useState<{ id: string; detail: OpenThread } | null>(null);
  const fromLoader = Boolean(loaded) && loaded!.detailFor === threadId;

  useEffect(() => {
    if (!threadId || fromLoader || !loaded) return;
    let live = true;
    void fetchThread({ data: { threadId } }).then((detail) => {
      if (!live) return;
      setFetched({ id: threadId, detail });
      // Reading marks it read, so the list's unread count is refreshed in the background.
      shellCache.keepOnce();
      void router.invalidate();
    });
    return () => {
      live = false;
    };
  }, [threadId, fromLoader, Boolean(loaded), router]);

  if (!threadId) return null;
  if (fromLoader) return loaded!.detail;
  return fetched?.id === threadId ? fetched.detail : undefined;
}
