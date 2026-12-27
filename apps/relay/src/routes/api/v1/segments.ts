import { createFileRoute } from "@tanstack/react-router";
import { segmentInput } from "../../../services/schemas";
import { corsPreflight } from "../../../api/cors";
import { apiRoute, data, readJson } from "../../../api/route";
import { createSegment, listSegments } from "../../../services/segments";

export const Route = createFileRoute("/api/v1/segments")({
  server: {
    handlers: {
      GET: apiRoute(async ({ env, p }) => data(await listSegments(env, p, p.appId)), { browser: true, need: { segment: ["read"] } }),
      POST: apiRoute(async ({ env, p, request }) => data(await createSegment(env, p, p.appId, segmentInput.parse(await readJson(request))), 201)),
      OPTIONS: corsPreflight(["GET", "POST"]),
    },
  },
});
