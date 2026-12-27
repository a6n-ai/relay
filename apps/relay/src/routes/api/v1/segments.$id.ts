import { createFileRoute } from "@tanstack/react-router";
import { segmentPatch } from "../../../services/schemas";
import { corsPreflight } from "../../../api/cors";
import { apiRoute, data, readJson } from "../../../api/route";
import { deleteSegment, getSegment, updateSegment } from "../../../services/segments";

export const Route = createFileRoute("/api/v1/segments/$id")({
  server: {
    handlers: {
      GET: apiRoute(async ({ env, p, params }) => data(await getSegment(env, p, params.id)), { browser: true, need: { segment: ["read"] } }),
      PATCH: apiRoute(async ({ env, p, params, request }) =>
        data(await updateSegment(env, p, params.id, segmentPatch.parse(await readJson(request)))),
      ),
      DELETE: apiRoute(async ({ env, p, params }) => {
        await deleteSegment(env, p, params.id);
        return new Response(null, { status: 204 });
      }),
      OPTIONS: corsPreflight(["GET", "PATCH", "DELETE"]),
    },
  },
});
