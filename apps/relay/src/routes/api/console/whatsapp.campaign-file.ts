import { createFileRoute } from "@tanstack/react-router";
import { WRITE } from "../../../console/needs";
import { consoleRoute } from "../../../console/route";
import { uploadCampaignFile } from "../../../services/whatsapp-campaigns";

export const Route = createFileRoute("/api/console/whatsapp/campaign-file")({
  server: {
    handlers: {
      POST: consoleRoute("whatsapp campaign file", WRITE("campaign", "send"), async ({ env, p, request }) => {
        const numberId = new URL(request.url).searchParams.get("numberId") ?? "";
        return Response.json(await uploadCampaignFile(env, p, numberId, request), { status: 201 });
      }),
    },
  },
});
