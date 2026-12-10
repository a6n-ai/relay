import { createFileRoute } from "@tanstack/react-router";
import { corsPreflight } from "../../../api/cors";
import { apiRoute, json } from "../../../api/route";
import { getMessage } from "../../../services/messages";

export const Route = createFileRoute("/api/v1/messages/$id")({
  server: {
    handlers: {
      GET: apiRoute(async ({ env, p, params }) => {
        const view = await getMessage(env, p, params.id);
        return view ? Response.json(view) : json({ error: "not found" }, 404);
      }, { browser: true, need: { log: ["read"] } }),
      OPTIONS: corsPreflight(["GET"]),
    },
  },
});
