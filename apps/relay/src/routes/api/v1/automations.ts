import { createFileRoute } from "@tanstack/react-router";
import { corsPreflight } from "../../../api/cors";
import { apiRoute, data, readJson } from "../../../api/route";
import { automationInput } from "../../../console/schemas";
import { createAutomation, listAutomations } from "../../../services/automations";

export const Route = createFileRoute("/api/v1/automations")({
  server: {
    handlers: {
      GET: apiRoute(async ({ env, p }) => data(await listAutomations(env, p, p.appId)), { browser: true, need: { automation: ["read"] } }),
      POST: apiRoute(async ({ env, p, request }) =>
        data(await createAutomation(env, p, p.appId, automationInput.parse(await readJson(request))), 201),
        { browser: true, need: { automation: ["write"] } },
      ),
      OPTIONS: corsPreflight(["GET", "POST"]),
    },
  },
});
