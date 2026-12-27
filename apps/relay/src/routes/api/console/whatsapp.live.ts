import { createFileRoute } from "@tanstack/react-router";
import { assertSameOrigin } from "../../../auth/session";
import { READ } from "../../../console/needs";
import { consoleRoute } from "../../../console/route";
import { clientFor } from "../../../do/client";

export const Route = createFileRoute("/api/console/whatsapp/live")({
  server: {
    handlers: {
      GET: consoleRoute("whatsapp live", READ("whatsapp", "read"), async ({ env, p, request }) => {
        // Browsers let any site open a WebSocket with our cookies, so only the origin tells ours apart.
        assertSameOrigin(env, request.headers);
        if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return new Response("Expected a WebSocket", { status: 426 });
        return clientFor(env, p.workspaceId).fetch(request);
      }),
    },
  },
});
