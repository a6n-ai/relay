import { createFileRoute } from "@tanstack/react-router";
import { consoleRoute } from "../../../console/route";
import { whatsappFile } from "../../../services/whatsapp-media";
import { RelayError } from "../../../shared/errors";
import { ID_MAX } from "../../../shared/limits";

export const Route = createFileRoute("/api/console/whatsapp/$messageId")({
  server: {
    handlers: {
      GET: consoleRoute("whatsapp file", {}, async ({ env, p, request, params }) => {
        if (params.messageId.length > ID_MAX) throw new RelayError("not found");
        return whatsappFile(env, p, params.messageId, request);
      }),
    },
  },
});
