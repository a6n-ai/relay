import { useCallback, useEffect, useRef, useState } from "react";
import { fetchWhatsAppConversation } from "../../console/whatsapp.fns";

const POLL_MS = 5_000;

type Loaded = Awaited<ReturnType<typeof fetchWhatsAppConversation>>;
export type Conversation = Extract<NonNullable<Loaded>, { conversation: unknown }>["conversation"];
export type ConversationState = { kind: "none" | "loading" | "missing" | "error" } | { kind: "open"; conversation: Conversation };

// The open conversation, refreshed while the page is visible. The list beside it refreshes on its own, less often.
export function useConversation(id: string | undefined): { state: ConversationState; reload: () => Promise<void> } {
  const [held, setHeld] = useState<{ id: string; state: ConversationState } | null>(null);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    if (!id) return;
    // Only the newest request counts, so a slow answer never replaces a newer one or another conversation.
    const request = ++latest.current;
    const show = (state: ConversationState) => {
      if (request === latest.current) setHeld({ id, state });
    };
    try {
      const res = await fetchWhatsAppConversation({ data: { conversationId: id } });
      show(res && "conversation" in res ? { kind: "open", conversation: res.conversation } : { kind: "missing" });
    } catch {
      // A failed refresh keeps what is on screen; the next one tries again.
      if (request === latest.current) setHeld((prev) => (prev?.id === id && prev.state.kind === "open" ? prev : { id, state: { kind: "error" } }));
    }
  }, [id]);

  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void reload();
    }, POLL_MS);
    return () => {
      latest.current++;
      window.clearInterval(timer);
    };
  }, [reload]);

  return { state: !id ? { kind: "none" } : held?.id === id ? held.state : { kind: "loading" }, reload };
}
