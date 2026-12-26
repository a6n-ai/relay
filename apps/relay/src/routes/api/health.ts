import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async () => {
        // try, not .then: a missing binding throws before there is a promise, and that is a failed ping too.
        const ping = async (db: D1Database) => {
          try {
            await db.prepare("SELECT 1").first();
            return true;
          } catch {
            return false;
          }
        };
        const d1 = (await Promise.all([ping(env.SECURITY_DB), ping(env.CORE_DB)])).every(Boolean);
        return Response.json({ ok: d1, d1 }, { status: d1 ? 200 : 503 });
      },
    },
  },
});
