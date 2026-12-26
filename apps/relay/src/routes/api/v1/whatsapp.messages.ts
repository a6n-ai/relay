import { createFileRoute } from "@tanstack/react-router";
import { apiRoute, readJson } from "../../../api/route";
import { sendWhatsAppMessage, whatsappSendSchema } from "../../../services/whatsapp-messages";

export const Route = createFileRoute("/api/v1/whatsapp/messages")({
  server: {
    handlers: {
      POST: apiRoute(async ({ env, p, request }) => {
        const input = whatsappSendSchema.parse(await readJson(request));
        return Response.json(await sendWhatsAppMessage(env, p, input), { status: 202 });
      }),
    },
  },
});
