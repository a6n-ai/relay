import { createFileRoute } from "@tanstack/react-router";
import { WRITE } from "../../../console/needs";
import { consoleRoute } from "../../../console/route";
import { uploadWhatsAppChatFile, uploadWhatsAppReplyFile } from "../../../services/whatsapp-inbox";
import { RelayError } from "../../../shared/errors";
import { ID_MAX } from "../../../shared/limits";

export const Route = createFileRoute("/api/console/whatsapp/uploads")({
  server: {
    handlers: {
      POST: consoleRoute("whatsapp upload", WRITE("whatsapp", "send"), async ({ env, p, request }) => {
        const query = new URL(request.url).searchParams;
        // A new chat has no conversation yet, so its file is for the number.
        const numberId = query.get("numberId");
        const id = numberId ?? query.get("conversationId") ?? "";
        if (!id || id.length > ID_MAX) throw new RelayError("not found");
        const upload = numberId ? uploadWhatsAppChatFile : uploadWhatsAppReplyFile;
        return Response.json(await upload(env, p, id, request), { status: 201 });
      }),
    },
  },
});
