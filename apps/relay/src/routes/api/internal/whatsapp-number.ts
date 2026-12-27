import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { guardInternal } from "../../../core/internal-guard";
import { addWhatsAppNumber } from "../../../services/whatsapp-numbers";
import { RelayError, statusOf } from "../../../shared/errors";

const id = z.string().trim().min(1).max(200);
const inputSchema = z.strictObject({
  workspaceId: id,
  appId: id,
  wabaId: z.string().regex(/^\d{5,30}$/),
  phoneNumberId: z.string().regex(/^\d{5,30}$/),
  phone: z.string().regex(/^\+[1-9]\d{6,14}$/),
  accessToken: z.string().trim().min(20).max(2000),
});

// Connects a number with a token from Meta's app dashboard, until clients can connect their own.
export const Route = createFileRoute("/api/internal/whatsapp-number")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const denied = guardInternal(request, env.SEED_SECRET);
        if (denied) return denied;
        const body = inputSchema.safeParse(await request.json().catch(() => undefined));
        if (!body.success) return Response.json({ error: "invalid input", fields: body.error.issues.map((i) => i.path.join(".")) }, { status: 400 });
        const { workspaceId, ...input } = body.data;
        try {
          return Response.json(await addWhatsAppNumber(env, { workspaceId, appId: null, keyId: null, userId: null, platformAdmin: true }, input), { status: 201 });
        } catch (err) {
          if (err instanceof RelayError) return Response.json({ error: err.message }, { status: statusOf(err) });
          throw err;
        }
      },
    },
  },
});
