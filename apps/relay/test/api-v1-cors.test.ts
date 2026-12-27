import { env, SELF } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { securityDb } from "../src/db/security/client";
import { app, embedSession, member, securityAudit, user, workspace } from "../src/db/security/schema";
import { createApiKey } from "../src/services/api-keys";
import { setEmbedOrigins } from "../src/services/embed-origins";
import { mintSession } from "../src/services/embed-sessions";
import type { KeyPrincipal } from "../src/services/principal";
import { applyMigrations } from "./migrate";

const ORIGIN = "https://staff.example.test";

beforeAll(async () => {
  await applyMigrations();
});

async function seed(slug: string) {
  const db = securityDb(env);
  const [ws] = await db.insert(workspace).values({ name: slug, slug }).returning();
  const [owner] = await db.insert(user).values({ name: slug, email: `${slug}@owner.test` }).returning();
  await db.insert(member).values({ organizationId: ws.id, userId: owner.id, role: "owner" });
  const admin = { workspaceId: ws.id, appId: null, userId: owner.id, keyId: null };
  const [a] = await db.insert(app).values({ workspaceId: ws.id, name: "one", slug: "one" }).returning();
  const [b] = await db.insert(app).values({ workspaceId: ws.id, name: "two", slug: "two" }).returning();
  await setEmbedOrigins(env, admin, a.id, [ORIGIN]);
  const keyA = await createApiKey(env, { workspaceId: ws.id, appId: a.id, name: "ka" });
  const keyB = await createApiKey(env, { workspaceId: ws.id, appId: b.id, name: "kb" });
  const principal: KeyPrincipal = { workspaceId: ws.id, appId: a.id, userId: null, keyId: keyA.id };
  const mint = async (grants: Record<string, string[]>) =>
    (await mintSession(env, principal, { subject: { id: "s" }, grants: grants as never, origin: ORIGIN })).token;
  return { ws, keyA: keyA.secret, keyB: keyB.secret, mint };
}

const call = (method: string, path: string, bearer?: string, origin?: string, body?: unknown) =>
  SELF.fetch(`https://relay.test/api/v1${path}`, {
    method,
    headers: {
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      ...(origin ? { origin } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

async function campaignFor(key: string): Promise<string> {
  const res = await call("POST", "/campaigns", key, undefined, { name: "C" });
  return ((await res.json()) as { data: { id: string } }).data.id;
}

describe("token requests are attributable and cache-safe", () => {
  it("records the staff subject and token id on audit rows written through a token", async () => {
    const { ws, keyA, mint } = await seed("cors-audit");
    const id = await campaignFor(keyA);
    const token = await mint({ campaign: ["read", "write"] });
    expect((await call("PATCH", `/campaigns/${id}`, token, ORIGIN, { name: "Renamed" })).status).toBe(200);
    const audits = await securityDb(env).select().from(securityAudit).where(eq(securityAudit.workspaceId, ws.id));
    const viaToken = audits.filter((r) => r.action !== "embed_session.mint" && r.data?.includes('"subjectId":"s"'));
    expect(viaToken.length).toBeGreaterThan(0);
    expect(viaToken.every((r) => r.data?.includes('"tokenId"'))).toBe(true);
    expect(audits.some((r) => r.data?.includes("rs_"))).toBe(false);
  });

  it("declares Vary: Origin on a refused response for an unregistered origin", async () => {
    const { mint } = await seed("cors-vary");
    const res = await call("GET", "/campaigns", await mint({ campaign: ["read"] }), "https://unregistered.example.test");
    expect(res.status).toBe(403);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    expect(res.headers.get("vary")?.toLowerCase()).toContain("origin");
  });
});

describe("browser-safe routes", () => {
  it("lets a campaign.read token list campaigns and answers CORS for its origin", async () => {
    const { keyA, mint } = await seed("cors-list");
    await campaignFor(keyA);
    const res = await call("GET", "/campaigns", await mint({ campaign: ["read"] }), ORIGIN);
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    expect(res.headers.get("vary")?.toLowerCase()).toContain("origin");
    expect(res.headers.get("access-control-allow-credentials")).toBeNull();
  });

  it("refuses a read token on write routes and keeps send separate from write", async () => {
    const { keyA, mint } = await seed("cors-need");
    const id = await campaignFor(keyA);
    const read = await mint({ campaign: ["read"] });
    expect((await call("PATCH", `/campaigns/${id}`, read, ORIGIN, { name: "X" })).status).toBe(403);
    expect((await call("POST", "/campaigns", read, ORIGIN, { name: "X" })).status).toBe(403);
    expect((await call("DELETE", `/campaigns/${id}`, read, ORIGIN)).status).toBe(403);

    const write = await mint({ campaign: ["read", "write"] });
    expect((await call("PATCH", `/campaigns/${id}`, write, ORIGIN, { name: "X" })).status).toBe(200);
    expect((await call("POST", `/campaigns/${id}/pause`, write, ORIGIN)).status).toBe(403);
    expect((await call("POST", `/campaigns/${id}/cancel`, write, ORIGIN)).status).toBe(403);
    expect((await call("POST", `/campaigns/${id}/schedule`, write, ORIGIN, { at: Date.now() + 3_600_000 })).status).toBe(403);

    const send = await mint({ campaign: ["send"] });
    const paused = await call("POST", `/campaigns/${id}/pause`, send, ORIGIN);
    expect(paused.status).toBe(409);
  });

  it("serves stats under campaign.read and a message under log.read", async () => {
    const { keyA, mint } = await seed("cors-stats");
    const id = await campaignFor(keyA);
    expect((await call("GET", `/campaigns/${id}/stats`, await mint({ campaign: ["read"] }), ORIGIN)).status).toBe(200);
    expect((await call("GET", "/messages/msg_missing", await mint({ campaign: ["read"] }), ORIGIN)).status).toBe(403);
    expect((await call("GET", "/messages/msg_missing", await mint({ log: ["read"] }), ORIGIN)).status).toBe(404);
  });

  it("hides another app's campaign from a token", async () => {
    const { keyB, mint } = await seed("cors-owned");
    const other = await campaignFor(keyB);
    const res = await call("GET", `/campaigns/${other}`, await mint({ campaign: ["read"] }), ORIGIN);
    expect(res.status).toBe(404);
    expect(res.headers.get("access-control-allow-origin")).toBe(ORIGIN);
  });

  it("gives the CORS header on a 401 so the browser can read it and fetch a new token", async () => {
    const { ws, keyA, mint } = await seed("cors-401");
    await campaignFor(keyA);
    const token = await mint({ campaign: ["read"] });
    await securityDb(env).update(embedSession).set({ expiresAt: Date.now() - 1 }).where(eq(embedSession.workspaceId, ws.id));
    const res = await call("GET", "/campaigns", token, ORIGIN);
    expect(res.status).toBe(401);
    expect(res.headers.get("access-control-allow-origin")).toBe(ORIGIN);
  });

  it("leaves rk_ calls without CORS headers and unchanged", async () => {
    const { keyA } = await seed("cors-rk");
    const res = await call("GET", "/campaigns", keyA);
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("routes that are not browser-safe", () => {
  it("reject tokens and send no CORS headers", async () => {
    const { mint } = await seed("cors-segments");
    const res = await call("GET", "/webhooks", await mint({ segment: ["read"] }), ORIGIN);
    expect(res.status).toBe(403);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    const pre = await SELF.fetch("https://relay.test/api/v1/webhooks", {
      method: "OPTIONS",
      headers: { origin: ORIGIN, "access-control-request-method": "GET" },
    });
    expect(pre.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("preflight", () => {
  const preflight = (origin: string, path = "/campaigns", method = "POST") =>
    SELF.fetch(`https://relay.test/api/v1${path}`, {
      method: "OPTIONS",
      headers: { origin, "access-control-request-method": method, "access-control-request-headers": "authorization" },
    });

  it("allows a registered origin with the route's methods", async () => {
    await seed("cors-pre-ok");
    const res = await preflight(ORIGIN);
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    expect(res.headers.get("access-control-allow-methods")).toBe("GET, POST, OPTIONS");
    expect(res.headers.get("access-control-allow-headers")).toBe("authorization, content-type");
    expect(res.headers.get("access-control-max-age")).toBe("600");
    expect(res.headers.get("access-control-allow-credentials")).toBeNull();
    expect(res.headers.get("vary")?.toLowerCase()).toContain("origin");
  });

  it("gives no allow-origin to an unregistered origin", async () => {
    await seed("cors-pre-no");
    const res = await preflight("https://evil.example.test");
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });
});
