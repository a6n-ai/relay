import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { corsPreflight } from "../../../api/cors";
import { apiRoute } from "../../../api/route";
import { removeSuppression } from "../../../services/suppressions";
import { SUPPRESSION_REASONS } from "../../../shared/mail";
import { emailSchema } from "../../../shared/schemas";

export const Route = createFileRoute("/api/v1/suppressions/$email")({
  server: {
    handlers: {
      DELETE: apiRoute(async ({ env, p, params, request }) => {
        const email = emailSchema.parse(params.email);
        const reason = z.enum(SUPPRESSION_REASONS).parse(new URL(request.url).searchParams.get("reason"));
        await removeSuppression(env, p, email, reason);
        return new Response(null, { status: 204 });
      }, { browser: true, need: { suppression: ["write"] } }),
      OPTIONS: corsPreflight(["DELETE"]),
    },
  },
});
