import { env, SELF } from "cloudflare:test";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { apiRoute, type ApiCtx } from "../src/api/route";
import { securityDb } from "../src/db/security/client";
import { app, member, user, workspace } from "../src/db/security/schema";
import { createApiKey } from "../src/services/api-keys";
import { setEmbedOrigins } from "../src/services/embed-origins";
import { mintSession } from "../src/services/embed-sessions";
import type { KeyPrincipal } from "../src/services/principal";
import { applyMigrations } from "./migrate";

const limit = vi.hoisted(() => ({ allow: true, calls: [] as string[] }));
vi.mock("../src/services/api-keys", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/services/api-keys")>()),
  withinRateLimit: async (_env: unknown, key: string) => {
    limit.calls.push(key);
    return limit.allow;
  },
}));

const ORIGIN = "https://staff.example.test";

beforeAll(async () => {
  await applyMigrations();
});

beforeEach(() => {
  limit.allow = true;
  limit.calls = [];
});

async function seed(slug: string, grants: Record<string, string[]> = { campaign: ["read"] }) {
  const db = securityDb(env);
  const [ws] = await db.insert(workspace).values({ name: slug, slug }).returning();
  const [owner] = await db.insert(user).values({ name: slug, email: `${slug}@owner.test` }).returning();
  await db.insert(member).values({ organizationId: ws.id, userId: owner.id, role: "owner" });
  const [a] = await db.insert(app).values({ workspaceId: ws.id, name: "one", slug: "one" }).returning();
  await setEmbedOrigins(env, { workspaceId: ws.id, appId: null, userId: owner.id, keyId: null }, a.id, [ORIGIN]);
  const key = await createApiKey(env, { workspaceId: ws.id, appId: a.id, name: "k" });
  const p: KeyPrincipal = { workspaceId: ws.id, appId: a.id, userId: null, keyId: key.id };
  const { token } = await mintSession(env, p, { subject: { id: "staff-1", name: "Sam" }, grants: grants as never, origin: ORIGIN });
  return { key, token, keyId: key.id };
}

const req = (bearer: string, origin?: string, method = "GET") =>
  new Request("https://relay.test/api/v1/x", { method, headers: { authorization: `Bearer ${bearer}`, ...(origin ? { origin } : {}) } });
const ok = vi.fn(async (_ctx: ApiCtx) => Response.json({ ok: true }));
const run = (handler: ReturnType<typeof apiRoute>, request: Request) => handler({ request, params: {} });

beforeEach(() => ok.mockClear());

describe("apiRoute with session tokens", () => {
  it("lets a token with the needed grant reach a browser-safe handler", async () => {
    const { token, keyId } = await seed("tk-ok");
    const res = await run(apiRoute(ok, { browser: true, need: { campaign: ["read"] } }), req(token, ORIGIN));
    expect(res.status).toBe(200);
    const ctx = ok.mock.calls[0][0] as ApiCtx & { p: { tokenId: string } };
    expect(ctx.p).toMatchObject({ keyId, subject: { id: "staff-1" }, userId: null });
    expect(ctx.p.tokenId).toBeTruthy();
  });

  it("refuses a token whose grants do not cover the need", async () => {
    const { token } = await seed("tk-need");
    const res = await run(apiRoute(ok, { browser: true, need: { campaign: ["write"] } }), req(token, ORIGIN));
    expect(res.status).toBe(403);
    expect(ok).not.toHaveBeenCalled();
  });

  it("refuses a token on a route that is not browser-safe", async () => {
    const { token } = await seed("tk-nobrowser");
    expect((await run(apiRoute(ok, { need: { campaign: ["read"] } }), req(token, ORIGIN))).status).toBe(403);
    expect((await run(apiRoute(ok), req(token, ORIGIN))).status).toBe(403);
    expect(ok).not.toHaveBeenCalled();
  });

  it("denies a token when the route names no need", async () => {
    const { token } = await seed("tk-noneed");
    expect((await run(apiRoute(ok, { browser: true }), req(token, ORIGIN))).status).toBe(403);
    expect(ok).not.toHaveBeenCalled();
  });

  it("passes the context to a need function", async () => {
    const { token } = await seed("tk-fn", { campaign: ["read", "send"] });
    const need = vi.fn((ctx: { request: Request }) => (ctx.request.method === "POST" ? { campaign: ["send" as const] } : { campaign: ["read" as const] }));
    expect((await run(apiRoute(ok, { browser: true, need }), req(token, ORIGIN, "POST"))).status).toBe(200);
    expect(need).toHaveBeenCalledOnce();
    expect(need.mock.calls[0][0].request.method).toBe("POST");
  });

  it("refuses a token from another origin or with no origin", async () => {
    const { token } = await seed("tk-origin");
    const handler = apiRoute(ok, { browser: true, need: { campaign: ["read"] } });
    expect((await run(handler, req(token, "https://evil.example.test"))).status).toBe(403);
    expect((await run(handler, req(token))).status).toBe(403);
    expect(ok).not.toHaveBeenCalled();
  });

  it("answers 401 for an expired or unknown token and never accepts one bearer kind on the other path", async () => {
    const { token, key } = await seed("tk-401");
    const handler = apiRoute(ok, { browser: true, need: { campaign: ["read"] } });
    expect((await run(handler, req(`rs_${"A".repeat(43)}`, ORIGIN))).status).toBe(401);
    expect((await run(handler, req(`rk_${token.slice(3)}`, ORIGIN))).status).toBe(401);
    expect((await run(handler, req(`rs_${key.secret.slice(3)}`, ORIGIN))).status).toBe(401);
    expect(ok).not.toHaveBeenCalled();
  });

  it("charges the parent key and the token to the rate limiter", async () => {
    const { token, keyId } = await seed("tk-rate");
    await run(apiRoute(ok, { browser: true, need: { campaign: ["read"] } }), req(token, ORIGIN));
    expect(limit.calls).toContain(keyId);
    expect(limit.calls).toHaveLength(2);
    limit.allow = false;
    const res = await run(apiRoute(ok, { browser: true, need: { campaign: ["read"] } }), req(token, ORIGIN));
    expect(res.status).toBe(429);
  });
});

describe("apiRoute throttles refused token requests", () => {
  it("charges the limiter before refusing a token for a missing grant or the wrong origin", async () => {
    const { token } = await seed("tk-throttle");
    await run(apiRoute(ok, { browser: true, need: { campaign: ["write"] } }), req(token, ORIGIN));
    expect(limit.calls).toHaveLength(2);
    limit.calls = [];
    await run(apiRoute(ok, { browser: true, need: { campaign: ["read"] } }), req(token, "https://other.example.test"));
    expect(limit.calls).toHaveLength(2);
    limit.allow = false;
    const res = await run(apiRoute(ok, { browser: true, need: { campaign: ["write"] } }), req(token, ORIGIN));
    expect(res.status).toBe(429);
    expect(ok).not.toHaveBeenCalled();
  });
});

describe("apiRoute with rk_ keys", () => {
  it("refuses a key on a request that carries an Origin header", async () => {
    const { key } = await seed("rk-origin");
    expect((await run(apiRoute(ok), req(key.secret, ORIGIN))).status).toBe(403);
    expect((await run(apiRoute(ok, { browser: true, need: { campaign: ["read"] } }), req(key.secret, ORIGIN))).status).toBe(403);
    expect(ok).not.toHaveBeenCalled();
  });

  it("keeps full access without an Origin header, whatever the route flags", async () => {
    const { key, keyId } = await seed("rk-plain");
    expect((await run(apiRoute(ok), req(key.secret))).status).toBe(200);
    expect((await run(apiRoute(ok, { browser: true, need: { campaign: ["write"] } }), req(key.secret))).status).toBe(200);
    const ctx = ok.mock.calls[0][0];
    expect(ctx.p.keyId).toBe(keyId);
    expect(ctx.p.grants).toBeUndefined();
    expect(limit.calls).toEqual([keyId, keyId]);
  });
});

describe("POST /api/v1/sessions", () => {
  const post = (bearer: string | undefined, body: unknown, origin?: string) =>
    SELF.fetch("https://relay.test/api/v1/sessions", {
      method: "POST",
      headers: { "content-type": "application/json", ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...(origin ? { origin } : {}) },
      body: JSON.stringify(body),
    });
  const body = { subject: { id: "staff-9", name: "Ari" }, grants: { campaign: ["read"], log: ["read"] }, origin: ORIGIN };

  it("mints a token for an rk_ key", async () => {
    const { key } = await seed("sx-ok");
    const res = await post(key.secret, body);
    expect(res.status).toBe(201);
    const { data } = (await res.json()) as { data: { token: string; expiresAt: number } };
    expect(data.token).toMatch(/^rs_/);
    expect(data.expiresAt).toBeGreaterThan(Date.now());
  });

  it("refuses no bearer, a token bearer, and a key sent from a browser", async () => {
    const { key, token } = await seed("sx-auth");
    expect((await post(undefined, body)).status).toBe(401);
    expect((await post(token, body, ORIGIN)).status).toBe(403);
    expect((await post(key.secret, body, ORIGIN)).status).toBe(403);
  });

  it("answers 400 for bad grants, an unregistered origin, or a missing subject, and echoes no secret", async () => {
    const { key } = await seed("sx-bad");
    const spies = (["log", "error", "warn"] as const).map((m) => vi.spyOn(console, m));
    for (const bad of [
      { ...body, grants: { member: ["create"] } },
      { ...body, origin: "https://evil.example.test" },
      { grants: body.grants, origin: ORIGIN },
      "not an object",
    ]) {
      const res = await post(key.secret, bad);
      expect(res.status).toBe(400);
      expect(await res.text()).not.toContain(key.secret);
    }
    for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toContain(key.secret);
    spies.forEach((s) => s.mockRestore());
  });
});
