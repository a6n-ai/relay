import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { corsPreflight } from "../../../api/cors";
import { apiRoute, json, readJson } from "../../../api/route";
import { cursorParam } from "../../../services/schemas";
import { addSuppression, listSuppressions } from "../../../services/suppressions";
import { STREAMS } from "../../../shared/mail";
import { emailSchema } from "../../../shared/schemas";

const addBody = z.object({ email: emailSchema, stream: z.enum(STREAMS).optional() });

export const Route = createFileRoute("/api/v1/suppressions")({
  server: {
    handlers: {
      GET: apiRoute(async ({ env, p, request }) => {
        const prefix = new URL(request.url).searchParams.get("prefix") ?? undefined;
        const page = await listSuppressions(env, p, { prefix: z.string().max(254).optional().parse(prefix), cursor: cursorParam(request) });
        return json({ data: page.rows, nextCursor: page.nextCursor });
      }, { browser: true, need: { suppression: ["read"] } }),
      POST: apiRoute(async ({ env, p, request }) => {
        await addSuppression(env, p, addBody.parse(await readJson(request)));
        return new Response(null, { status: 204 });
      }, { browser: true, need: { suppression: ["write"] } }),
      OPTIONS: corsPreflight(["GET", "POST"]),
    },
  },
});
