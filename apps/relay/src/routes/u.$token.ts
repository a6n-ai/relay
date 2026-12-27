import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { changePreferences, readPreferences, readPublishedPage, undoLastPreference } from "../services/preferences";
import { readUnsubscribeToken } from "../core/unsubscribe";
import { messagePage, preferencePage, resultPage } from "../core/unsubscribe-page";

const SECURITY = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  "Referrer-Policy": "no-referrer",
  "Content-Type": "text/html; charset=utf-8",
};

const respond = (status: number, html: string) => new Response(html, { status, headers: SECURITY });
const INVALID = "This link is not valid.";

// Mail apps post "List-Unsubscribe=One-Click", and links in older pages post nothing: anything that names no action stops everything.
async function readForm(request: Request): Promise<{ action: string; topics: string[] }> {
  const form = await request.formData().catch(() => null);
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  return { action: text(form?.get("action")), topics: (form?.getAll("topic") ?? []).map(text).filter(Boolean) };
}

export const Route = createFileRoute("/u/$token")({
  server: {
    handlers: {
      // Read-only: link scanners and prefetchers send GET, so only POST writes.
      GET: async ({ params }) => {
        const token = await readUnsubscribeToken(env.UNSUBSCRIBE_SECRET, params.token);
        if (!token) return respond(400, messagePage(INVALID));
        const { workspaceId, messageId } = token;
        const [view, published] = await Promise.all([
          readPreferences(env, workspaceId, messageId),
          readPublishedPage(env, workspaceId, messageId, "unsubscribe"),
        ]);
        return respond(200, preferencePage(view, published));
      },
      POST: async ({ params, request }) => {
        const token = await readUnsubscribeToken(env.UNSUBSCRIBE_SECRET, params.token);
        if (!token) return respond(400, messagePage(INVALID));
        const limit = await env.API_LIMIT.limit({ key: `unsub:${request.headers.get("cf-connecting-ip") ?? "none"}` });
        if (!limit.success) return respond(429, messagePage("Too many requests. Try again later."));
        const { workspaceId, messageId } = token;
        const { action, topics } = await readForm(request);
        const success = () => readPublishedPage(env, workspaceId, messageId, "success");
        if (action === "undo") {
          const undone = await undoLastPreference(env, workspaceId, messageId);
          return respond(200, resultPage(undone ? "undone" : "undo_expired", false, await success()));
        }
        await changePreferences(env, workspaceId, messageId, action === "save" ? topics : action === "return" ? "return" : "stop");
        const [now, published] = await Promise.all([readPreferences(env, workspaceId, messageId), success()]);
        const result = action === "save" ? "saved" : action === "return" ? "returned" : "stopped";
        return respond(200, resultPage(result, now?.canUndo ?? false, published));
      },
    },
  },
});
