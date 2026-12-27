import { createFileRoute } from "@tanstack/react-router";
import { consoleRoute } from "../console/route";
import { exportMembers } from "../services/segments";
import { RelayError } from "../shared/errors";
import { ID_MAX } from "../shared/limits";

export const Route = createFileRoute("/segments/$segmentId/export")({
  server: {
    handlers: {
      GET: consoleRoute("export", { permission: { segment: ["import"] }, refuseSuspended: true }, async ({ env, p, params }) => {
        if (params.segmentId.length > ID_MAX) throw new RelayError("not found");
        return exportMembers(env, p, params.segmentId);
      }),
    },
  },
});
