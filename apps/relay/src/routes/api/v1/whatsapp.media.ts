import { createFileRoute } from "@tanstack/react-router";
import { apiRoute } from "../../../api/route";
import { uploadWhatsAppFile } from "../../../services/whatsapp-media";

export const Route = createFileRoute("/api/v1/whatsapp/media")({
  server: {
    handlers: {
      POST: apiRoute(async ({ env, p, request }) => Response.json(await uploadWhatsAppFile(env, p, request), { status: 201 })),
    },
  },
});
