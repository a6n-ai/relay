import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { apiRoute, json, readJson } from "../../../api/route";
import { addSuppression, listSuppressions } from "../../../services/suppressions";
import { STREAMS } from "../../../shared/mail";
import { emailSchema } from "../../../shared/schemas";

export const addBody = z.object({ email: emailSchema, stream: z.enum(STREAMS).optional() });

export const Route = createFileRoute("/api/v1/suppressions")({
  server: {
    handlers: {
      GET: apiRoute(async ({ env, p, request }) => {
        const query = new URL(request.url).searchParams;
        const prefix = query.get("prefix") ?? undefined;
        // This list pages by address, not by time, so its cursor has its own shape. The list checks it.
        const cursor = z.string().max(300).optional().parse(query.get("cursor") ?? undefined);
        const page = await listSuppressions(env, p, { prefix: z.string().max(254).optional().parse(prefix), cursor });
        return json({ data: page.rows, nextCursor: page.nextCursor });
      }),
      POST: apiRoute(async ({ env, p, request }) => {
        await addSuppression(env, p, addBody.parse(await readJson(request)));
        return new Response(null, { status: 204 });
      }),
    },
  },
});
