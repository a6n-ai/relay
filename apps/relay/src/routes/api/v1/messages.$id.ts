import { createFileRoute } from "@tanstack/react-router";
import { corsPreflight } from "../../../api/cors";
import { apiRoute, json } from "../../../api/route";
import { getMessage } from "../../../services/messages";

export const Route = createFileRoute("/api/v1/messages/$id")({
  server: {
    handlers: {
      GET: apiRoute(async ({ env, p, params }) => {
        const view = await getMessage(env, p, params.id);
        // log.read is the sent-mail log; inbound mail needs the mailbox grant, which a browser token never holds.
        if (!view || ("tokenId" in p && view.direction === "in")) return json({ error: "not found" }, 404);
        return Response.json(view);
      }, { browser: true, need: { log: ["read"] } }),
      OPTIONS: corsPreflight(["GET"]),
    },
  },
});
