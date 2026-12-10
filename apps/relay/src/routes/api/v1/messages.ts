import { createFileRoute } from "@tanstack/react-router";
import { corsPreflight } from "../../../api/cors";
import { apiRoute, json, readJson } from "../../../api/route";
import { listAppMessages, sendMessage } from "../../../services/messages";
import { cursorParam, messageListInput } from "../../../services/schemas";
import { sendBody } from "../../../shared/schemas";

export const Route = createFileRoute("/api/v1/messages")({
  server: {
    handlers: {
      GET: apiRoute(async ({ env, p, request }) => {
        const q = new URL(request.url).searchParams;
        const filter = messageListInput.parse({ status: q.get("status") ?? undefined, email: q.get("email") ?? undefined });
        const page = await listAppMessages(env, p, { ...filter, cursor: cursorParam(request) });
        return json({ data: page.rows, nextCursor: page.nextCursor });
      }, { browser: true, need: { log: ["read"] } }),
      POST: apiRoute(async ({ env, p, request }) => {
        const input = sendBody.parse(await readJson(request));
        return Response.json(await sendMessage(env, p, input), { status: 202 });
      }),
      OPTIONS: corsPreflight(["GET"]),
    },
  },
});
