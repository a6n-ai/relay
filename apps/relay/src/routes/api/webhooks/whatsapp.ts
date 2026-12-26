import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { receiveWhatsAppWebhook, verifyWhatsAppChallenge } from "../../../services/whatsapp-webhook";

export const Route = createFileRoute("/api/webhooks/whatsapp")({
  server: {
    handlers: {
      GET: ({ request }) => verifyWhatsAppChallenge(env, request),
      POST: ({ request }) => receiveWhatsAppWebhook(env, request),
    },
  },
});
