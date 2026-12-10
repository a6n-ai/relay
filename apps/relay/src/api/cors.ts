import { env } from "cloudflare:workers";
import { and, eq, sql } from "drizzle-orm";
import { securityDb } from "../db/security/client";
import { app, workspace } from "../db/security/schema";
import type { Env } from "../env";

// A browser only reads a response, or sends the real request, when the origin is one some active app registered. The token's bound origin and grants are the real gate.
export async function originRegistered(env: Env, origin: string): Promise<boolean> {
  const [row] = await securityDb(env)
    .select({ id: app.id })
    .from(app)
    .innerJoin(workspace, eq(workspace.id, app.workspaceId))
    .where(and(eq(workspace.status, "active"), sql`exists (select 1 from json_each(${app.embedOrigins}) where value = ${origin})`))
    .limit(1);
  return !!row;
}

const allowOrigin = (headers: Headers, origin: string) => {
  headers.set("access-control-allow-origin", origin);
  headers.append("vary", "origin");
};

export async function withCors(env: Env, request: Request, res: Response): Promise<Response> {
  const origin = request.headers.get("origin");
  const out = new Response(res.body, res);
  if (origin && (await originRegistered(env, origin))) allowOrigin(out.headers, origin);
  else out.headers.append("vary", "origin");
  return out;
}

export function corsPreflight(methods: readonly string[]) {
  return async ({ request }: { request: Request }): Promise<Response> => {
    const origin = request.headers.get("origin");
    const headers = new Headers({ vary: "origin" });
    if (origin && (await originRegistered(env, origin))) {
      allowOrigin(headers, origin);
      headers.set("access-control-allow-methods", [...methods, "OPTIONS"].join(", "));
      headers.set("access-control-allow-headers", "authorization, content-type");
      headers.set("access-control-max-age", "600");
    }
    return new Response(null, { status: 204, headers });
  };
}
