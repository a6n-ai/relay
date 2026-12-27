import { createFileRoute } from "@tanstack/react-router";
import { apiRoute } from "../../../api/route";
import { exportMembers } from "../../../services/segments";

export const Route = createFileRoute("/api/v1/segments/$id/export")({
  server: {
    handlers: {
      GET: apiRoute(({ env, p, params }) => exportMembers(env, p, params.id)),
    },
  },
});
