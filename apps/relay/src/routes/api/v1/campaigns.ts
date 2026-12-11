import { createFileRoute } from "@tanstack/react-router";
import { corsPreflight } from "../../../api/cors";
import { apiRoute, data, json, readJson } from "../../../api/route";
import { createCampaign, listCampaigns } from "../../../services/campaigns";
import { campaignCreateInput, cursorParam } from "../../../services/schemas";

export const Route = createFileRoute("/api/v1/campaigns")({
  server: {
    handlers: {
      GET: apiRoute(async ({ env, p, request }) => {
        const q = new URL(request.url).searchParams;
        const page = await listCampaigns(env, p, p.appId, cursorParam(request), { q: q.get("q") ?? undefined, status: q.get("status") || undefined });
        return json({ data: page.rows, nextCursor: page.nextCursor });
      }, { browser: true, need: { campaign: ["read"] } }),
      POST: apiRoute(async ({ env, p, request }) =>
        data(await createCampaign(env, p, p.appId, campaignCreateInput.parse(await readJson(request))), 201),
        { browser: true, need: { campaign: ["write"] } },
      ),
      OPTIONS: corsPreflight(["GET", "POST"]),
    },
  },
});
