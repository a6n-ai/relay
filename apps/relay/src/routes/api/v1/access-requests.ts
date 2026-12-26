import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { ZodError } from "zod";
import { json, readJson } from "../../../api/route";
import { logFailure } from "../../../core/log";
import { accessRequestInput, submitAccessRequest } from "../../../services/access-requests";
import { statusOf } from "../../../shared/errors";

// Public, for an AI app asking on behalf of someone with no account yet. The caps in submitAccessRequest limit it, and a person still approves each one.
export const Route = createFileRoute("/api/v1/access-requests")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const input = accessRequestInput.parse(await readJson(request));
          await submitAccessRequest(env, input, request.headers.get("cf-connecting-ip"));
          return json({ status: "received", next: "A person reviews each request. Relay emails the address when it is approved." }, 202);
        } catch (err) {
          if (err instanceof ZodError) return json({ error: err.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") }, 400);
          const status = statusOf(err) ?? 500;
          if (status < 500) return json({ error: (err as Error).message }, status);
          logFailure("access request", status, err);
          return json({ error: "internal error" }, status);
        }
      },
    },
  },
});
