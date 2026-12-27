import { createFileRoute } from "@tanstack/react-router";
import { apiRoute } from "../../../api/route";
import { whatsappFileForApp } from "../../../services/whatsapp-media";
import { RelayError } from "../../../shared/errors";
import { ID_MAX } from "../../../shared/limits";

export const Route = createFileRoute("/api/v1/whatsapp/media/$messageId")({
  server: {
    handlers: {
      GET: apiRoute(async ({ env, p, request, params }) => {
        if (params.messageId.length > ID_MAX) throw new RelayError("not found");
        return whatsappFileForApp(env, p, params.messageId, request);
      }),
    },
  },
});
