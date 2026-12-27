import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { receiveOwnAppWebhook, verifyOwnAppChallenge } from "../../../services/whatsapp-webhook";

export const Route = createFileRoute("/api/webhooks/whatsapp_/$metaAppRef")({
  server: {
    handlers: {
      GET: ({ request, params }) => verifyOwnAppChallenge(env, params.metaAppRef, request),
      POST: ({ request, params }) => receiveOwnAppWebhook(env, params.metaAppRef, request),
    },
  },
});
