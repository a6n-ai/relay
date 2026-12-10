import { createFileRoute } from "@tanstack/react-router";
import { corsPreflight } from "../../../api/cors";
import { apiRoute, data, json } from "../../../api/route";
import { enableAutomation } from "../../../services/automations";

export const Route = createFileRoute("/api/v1/automations/$id/$action")({
  server: {
    handlers: {
      POST: apiRoute(async ({ env, p, params }) => {
        if (params.action !== "enable" && params.action !== "disable") return json({ error: "not found" }, 404);
        return data(await enableAutomation(env, p, params.id, params.action === "enable"));
      }, { browser: true, need: { automation: ["write"] } }),
      OPTIONS: corsPreflight(["POST"]),
    },
  },
});
