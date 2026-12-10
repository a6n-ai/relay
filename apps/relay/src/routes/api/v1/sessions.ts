import { createFileRoute } from "@tanstack/react-router";
import { apiRoute, data, readJson } from "../../../api/route";
import { mintSession, type MintInput } from "../../../services/embed-sessions";
import { sessionCreateInput } from "../../../services/schemas";

export const Route = createFileRoute("/api/v1/sessions")({
  server: {
    handlers: {
      POST: apiRoute(async ({ env, p, request }) => data(await mintSession(env, p, sessionCreateInput.parse(await readJson(request)) as MintInput), 201)),
    },
  },
});
