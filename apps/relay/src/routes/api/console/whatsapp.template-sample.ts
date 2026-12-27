import { createFileRoute } from "@tanstack/react-router";
import { WRITE } from "../../../console/needs";
import { consoleRoute } from "../../../console/route";
import { uploadTemplateSample } from "../../../services/whatsapp-templates";
import { RelayError } from "../../../shared/errors";
import { ID_MAX } from "../../../shared/limits";

export const Route = createFileRoute("/api/console/whatsapp/template-sample")({
  server: {
    handlers: {
      POST: consoleRoute("whatsapp template sample", WRITE("whatsapp", "manage"), async ({ env, p, request }) => {
        const accountId = new URL(request.url).searchParams.get("accountId") ?? "";
        if (!accountId || accountId.length > ID_MAX) throw new RelayError("not found");
        return Response.json(await uploadTemplateSample(env, p, accountId, request), { status: 201 });
      }),
    },
  },
});
