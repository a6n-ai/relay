import { createFileRoute } from "@tanstack/react-router";
import { campaignPatch } from "../../../services/schemas";
import { corsPreflight } from "../../../api/cors";
import { apiRoute, data, readJson } from "../../../api/route";
import { deleteCampaign, getCampaign, updateCampaign } from "../../../services/campaigns";

export const Route = createFileRoute("/api/v1/campaigns/$id")({
  server: {
    handlers: {
      GET: apiRoute(async ({ env, p, params }) => data(await getCampaign(env, p, params.id)), { browser: true, need: { campaign: ["read"] } }),
      PATCH: apiRoute(async ({ env, p, params, request }) =>
        data(await updateCampaign(env, p, params.id, campaignPatch.parse(await readJson(request)))),
        { browser: true, need: { campaign: ["write"] } },
      ),
      DELETE: apiRoute(async ({ env, p, params }) => {
        await deleteCampaign(env, p, params.id);
        return new Response(null, { status: 204 });
      }, { browser: true, need: { campaign: ["write"] } }),
      OPTIONS: corsPreflight(["GET", "PATCH", "DELETE"]),
    },
  },
});
