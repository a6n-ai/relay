import { env } from "cloudflare:workers";
import { ZodError } from "zod";
import { withCors } from "./cors";
import { resolveBearer, withinRateLimit } from "../services/api-keys";
import type { KeyPrincipal, TokenPrincipal } from "../services/principal";
import { allows, type Permission } from "../shared/permissions";
import { logFailure } from "../core/log";
import { ERRORS, RelayError, statusOf } from "../shared/errors";
import type { Env } from "../env";

export type ApiCtx = { env: Env; p: KeyPrincipal | TokenPrincipal; request: Request; params: Record<string, string> };
export type ApiRouteOptions = { browser?: boolean; need?: Permission | ((ctx: ApiCtx) => Permission) };

const forbidden = () => json({ error: "forbidden" }, 403);

export const json = (body: unknown, status = 200) => Response.json(body, { status });
export const data = (value: unknown, status = 200) => Response.json({ data: value }, { status });
// Fits three 5 MB attachments as base64 plus the bodies. A chunked body has no length, so the cap is counted while reading.
const MAX_API_BODY_BYTES = 25 * 1024 * 1024;

export async function readBytes(request: Request, max: number): Promise<Uint8Array<ArrayBuffer> | undefined> {
  if (Number(request.headers.get("content-length") ?? 0) > max) throw new RelayError("body too large");
  if (!request.body) return undefined;
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body.getReader();
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    size += r.value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new RelayError("body too large");
    }
    chunks.push(r.value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.byteLength;
  }
  return bytes;
}

export async function readJson(request: Request, max = MAX_API_BODY_BYTES): Promise<unknown> {
  const bytes = await readBytes(request, max);
  if (!bytes) return undefined;
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return undefined;
  }
}

// A token reaches only routes flagged browser, from the origin it was minted for, and only with a grant that covers the route's need.
function tokenAllowed(ctx: ApiCtx, p: TokenPrincipal, opts: ApiRouteOptions): boolean {
  if (!opts.browser || !opts.need) return false;
  if (ctx.request.headers.get("origin") !== p.origin) return false;
  return allows(p.grants, typeof opts.need === "function" ? opts.need(ctx) : opts.need);
}

// The one auth and rate-limit path for /api/v1 routes. A malformed body is a 400, never a 500.
export function apiRoute(handler: (ctx: ApiCtx) => Promise<Response>, opts: ApiRouteOptions = {}) {
  const serve = authedRoute(handler, opts);
  // Browser-safe routes answer CORS on every outcome, so the SDK can read a 401 and fetch a fresh token.
  return opts.browser ? async (args: RouteArgs) => withCors(env, args.request, await serve(args)) : serve;
}

type RouteArgs = { request: Request; params: Record<string, string> };

function authedRoute(handler: (ctx: ApiCtx) => Promise<Response>, opts: ApiRouteOptions) {
  return async ({ request, params }: RouteArgs): Promise<Response> => {
    const p = await resolveBearer(env, request);
    if (!p) return json({ error: "unauthorized" }, 401);
    const ctx: ApiCtx = { env, p, request, params };
    if (!(await withinRateLimit(env, p.keyId)) || ("tokenId" in p && !(await withinRateLimit(env, p.tokenId)))) {
      return json({ error: "rate limited" }, ERRORS["rate limited"].status);
    }
    // An rk_ key is a server secret: a request carrying an Origin header came from a browser.
    if ("tokenId" in p ? !tokenAllowed(ctx, p, opts) : request.headers.has("origin")) return forbidden();
    try {
      return await handler(ctx);
    } catch (err) {
      const where = `api ${request.method} ${new URL(request.url).pathname} key=${p.keyId}`;
      const fail = (error: string, status: number, cause: unknown = err) => {
        logFailure(where, status, cause);
        return json({ error }, status);
      };
      if (err instanceof ZodError) {
        // Field paths and issue codes only: the submitted values stay out of the log.
        return fail("invalid input", 400, `invalid input at ${err.issues.map((i) => `${i.path.join(".") || "(root)"}:${i.code}`).join(", ")}`);
      }
      // A ClientDO refusal crosses RPC as a plain Error that keeps only the code.
      const status = statusOf(err);
      if (status) return fail((err as Error).message, status);
      logFailure(where, 500, err);
      throw err;
    }
  };
}
