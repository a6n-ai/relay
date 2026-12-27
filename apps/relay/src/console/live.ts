import { assertSameOrigin } from "../auth/session";
import { clientFor } from "../do/client";
import type { LiveTopic } from "../shared/live";
import type { Need } from "./needs";
import { consoleRoute } from "./route";

// The WebSocket behind useLive. It carries no data, only word that something changed.
export const liveRoute = (topic: LiveTopic, need: Need) =>
  consoleRoute(`live ${topic}`, need, async ({ env, p, request }) => {
    // Browsers let any site open a WebSocket with our cookies, so only the origin tells ours apart.
    assertSameOrigin(env, request.headers);
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return new Response("Expected a WebSocket", { status: 426 });
    return clientFor(env, p.workspaceId).fetch(`https://workspace/${topic}`, { headers: { upgrade: "websocket" } });
  });
