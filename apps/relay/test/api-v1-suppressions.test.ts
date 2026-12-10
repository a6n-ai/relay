import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { securityDb } from "../src/db/security/client";
import { app, member, user, workspace } from "../src/db/security/schema";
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
  const principal: KeyPrincipal = { workspaceId: ws.id, appId: a.id, userId: null, keyId: keyA.id };
  const mint = async (grants: Record<string, string[]>) =>
    (await mintSession(env, principal, { subject: { id: "s" }, grants: grants as never, origin: ORIGIN })).token;
  return { ws, appA: a.id, appB: b.id, keyA: keyA.secret, mint };
}


const call = (method: string, path: string, bearer: string, origin?: string, body?: unknown) =>
  SELF.fetch(`https://relay.test/api/v1${path}`, {
    method,
    headers: {
      authorization: `Bearer ${bearer}`,
      ...(origin ? { origin } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

type Page = { data: { email: string; reason: string }[]; nextCursor: string | null };
const list = async (path: string, token: string) => (await (await call("GET", path, token, ORIGIN)).json()) as Page;

describe("suppression routes", () => {
  it("adds, lists with a prefix filter, and deletes by email and reason", async () => {
    const t = await seed("sup-flow");
    const token = await t.mint({ suppression: ["read", "write"] });
    expect((await call("POST", "/suppressions", token, ORIGIN, { email: "Ann@Example.com" })).status).toBe(204);
    expect((await call("POST", "/suppressions", token, ORIGIN, { email: "bob@example.com" })).status).toBe(204);
    expect((await list("/suppressions", token)).data.map((r) => r.email)).toEqual(["ann@example.com", "bob@example.com"]);
    expect((await list("/suppressions?prefix=bo", token)).data.map((r) => r.email)).toEqual(["bob@example.com"]);
    const gone = await call("DELETE", `/suppressions/${encodeURIComponent("ann@example.com")}?reason=manual`, token, ORIGIN);
    expect(gone.status).toBe(204);
    expect(gone.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    expect((await list("/suppressions", token)).data.map((r) => r.email)).toEqual(["bob@example.com"]);
    expect((await call("DELETE", `/suppressions/${encodeURIComponent("ann@example.com")}?reason=manual`, token, ORIGIN)).status).toBe(404);
  });

  it("refuses the wrong grant", async () => {
    const t = await seed("sup-grant");
    const logOnly = await t.mint({ log: ["read"] });
    expect((await call("GET", "/suppressions", logOnly, ORIGIN)).status).toBe(403);
    const read = await t.mint({ suppression: ["read"] });
    expect((await call("GET", "/suppressions", read, ORIGIN)).status).toBe(200);
    expect((await call("POST", "/suppressions", read, ORIGIN, { email: "x@example.com" })).status).toBe(403);
    expect((await call("DELETE", "/suppressions/x%40example.com?reason=manual", read, ORIGIN)).status).toBe(403);
    const write = await t.mint({ suppression: ["write"] });
    expect((await call("GET", "/suppressions", write, ORIGIN)).status).toBe(403);
  });

  it("never shows another workspace's addresses", async () => {
    const one = await seed("sup-iso-one");
    const two = await seed("sup-iso-two");
    await call("POST", "/suppressions", await one.mint({ suppression: ["write"] }), ORIGIN, { email: "secret@example.com" });
    expect((await list("/suppressions", await two.mint({ suppression: ["read"] }))).data).toEqual([]);
    const del = await call("DELETE", "/suppressions/secret%40example.com?reason=manual", await two.mint({ suppression: ["write"] }), ORIGIN);
    expect(del.status).toBe(404);
  });

  it("rejects an invalid email, reason and cursor with 400", async () => {
    const t = await seed("sup-bad");
    const token = await t.mint({ suppression: ["read", "write"] });
    expect((await call("POST", "/suppressions", token, ORIGIN, { email: "nope" })).status).toBe(400);
    expect((await call("DELETE", "/suppressions/nope?reason=manual", token, ORIGIN)).status).toBe(400);
    expect((await call("DELETE", "/suppressions/a%40example.com?reason=other", token, ORIGIN)).status).toBe(400);
    expect((await call("GET", "/suppressions?cursor=x", token, ORIGIN)).status).toBe(400);
  });

  it("answers preflight for both paths", async () => {
    await seed("sup-pre");
    for (const [path, methods] of [["/suppressions", "GET, POST, OPTIONS"], ["/suppressions/a%40example.com", "DELETE, OPTIONS"]] as const) {
      const res = await SELF.fetch(`https://relay.test/api/v1${path}`, { method: "OPTIONS", headers: { origin: ORIGIN } });
      expect(res.headers.get("access-control-allow-methods")).toBe(methods);
    }
  });

  it("mints suppression grants but still refuses sending", async () => {
    const t = await seed("sup-mint");
    await expect(t.mint({ suppression: ["read", "write"], automation: ["read", "write"] })).resolves.toMatch(/^rs_/);
    await expect(t.mint({ sending: ["read"] })).rejects.toMatchObject({ message: "invalid input" });
  });
});
