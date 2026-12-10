import { createFileRoute } from "@tanstack/react-router";
import { corsPreflight } from "../../../api/cors";
import { apiRoute, data, readJson } from "../../../api/route";
import { automationPatch } from "../../../console/schemas";
import { deleteAutomation, getAutomation, updateAutomation } from "../../../services/automations";

export const Route = createFileRoute("/api/v1/automations/$id")({
  server: {
    handlers: {
      GET: apiRoute(async ({ env, p, params }) => data(await getAutomation(env, p, params.id)), { browser: true, need: { automation: ["read"] } }),
      PATCH: apiRoute(async ({ env, p, params, request }) =>
        data(await updateAutomation(env, p, params.id, automationPatch.parse(await readJson(request)))),
        { browser: true, need: { automation: ["write"] } },
      ),
      DELETE: apiRoute(async ({ env, p, params }) => {
        await deleteAutomation(env, p, params.id);
        return new Response(null, { status: 204 });
      }, { browser: true, need: { automation: ["write"] } }),
      OPTIONS: corsPreflight(["GET", "PATCH", "DELETE"]),
    },
  },
});
