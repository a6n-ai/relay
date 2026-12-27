import { createFileRoute } from "@tanstack/react-router";
import { WRITE } from "../../../console/needs";
import { consoleRoute } from "../../../console/route";
import { uploadWhatsAppReplyFile } from "../../../services/whatsapp-inbox";
import { RelayError } from "../../../shared/errors";
import { ID_MAX } from "../../../shared/limits";

export const Route = createFileRoute("/api/console/whatsapp/uploads")({
  server: {
    handlers: {
      POST: consoleRoute("whatsapp upload", WRITE("whatsapp", "send"), async ({ env, p, request }) => {
        const conversationId = new URL(request.url).searchParams.get("conversationId") ?? "";
        if (!conversationId || conversationId.length > ID_MAX) throw new RelayError("not found");
        return Response.json(await uploadWhatsAppReplyFile(env, p, conversationId, request), { status: 201 });
      }),
    },
  },
});
