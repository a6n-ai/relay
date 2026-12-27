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
const listWith = async (path: string, key: string) => (await (await call("GET", path, key)).json()) as Page;

// Suppressions are workspace-wide, not per app, so a browser token (one app, one staff member) must never reach them.
describe("suppression routes are server-only", () => {
  it("adds, lists with a prefix filter, and deletes by email and reason with a key", async () => {
    const t = await seed("sup-flow");
    expect((await call("POST", "/suppressions", t.keyA, undefined, { email: "Ann@Example.com" })).status).toBe(204);
    expect((await call("POST", "/suppressions", t.keyA, undefined, { email: "bob@example.com" })).status).toBe(204);
    expect((await listWith("/suppressions", t.keyA)).data.map((r) => r.email)).toEqual(["ann@example.com", "bob@example.com"]);
    expect((await listWith("/suppressions?prefix=bo", t.keyA)).data.map((r) => r.email)).toEqual(["bob@example.com"]);
    expect((await call("DELETE", `/suppressions/${encodeURIComponent("ann@example.com")}?reason=manual`, t.keyA)).status).toBe(204);
    expect((await listWith("/suppressions", t.keyA)).data.map((r) => r.email)).toEqual(["bob@example.com"]);
    expect((await call("DELETE", `/suppressions/${encodeURIComponent("ann@example.com")}?reason=manual`, t.keyA)).status).toBe(404);
  });

  it("never shows another workspace's addresses", async () => {
    const one = await seed("sup-iso-one");
    const two = await seed("sup-iso-two");
    await call("POST", "/suppressions", one.keyA, undefined, { email: "secret@example.com" });
    expect((await listWith("/suppressions", two.keyA)).data).toEqual([]);
    expect((await call("DELETE", "/suppressions/secret%40example.com?reason=manual", two.keyA)).status).toBe(404);
  });

  it("reads every page with the cursor it hands out", async () => {
    const t = await seed("sup-pages");
    const emails = Array.from({ length: 60 }, (_, i) => `p${String(i).padStart(2, "0")}@example.com`);
    for (const email of emails) await call("POST", "/suppressions", t.keyA, undefined, { email });
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const res = await call("GET", `/suppressions${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`, t.keyA);
      expect(res.status).toBe(200);
      const page = (await res.json()) as { data: { email: string }[]; nextCursor: string | null };
      seen.push(...page.data.map((r) => r.email));
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen).toEqual(emails);
  });

  it("rejects an invalid email, reason and cursor with 400", async () => {
    const t = await seed("sup-bad");
    expect((await call("POST", "/suppressions", t.keyA, undefined, { email: "nope" })).status).toBe(400);
    expect((await call("DELETE", "/suppressions/nope?reason=manual", t.keyA)).status).toBe(400);
    expect((await call("DELETE", "/suppressions/a%40example.com?reason=other", t.keyA)).status).toBe(400);
    expect((await call("GET", "/suppressions?cursor=x", t.keyA)).status).toBe(400);
  });

  it("refuses suppression grants at mint, so no browser token can ever hold them", async () => {
    const t = await seed("sup-mint");
    await expect(t.mint({ suppression: ["read"] })).rejects.toMatchObject({ message: "invalid input" });
    await expect(t.mint({ suppression: ["read", "write"] })).rejects.toMatchObject({ message: "invalid input" });
    await expect(t.mint({ sending: ["read"] })).rejects.toMatchObject({ message: "invalid input" });
    await expect(t.mint({ automation: ["read"] })).rejects.toMatchObject({ message: "invalid input" });
  });

  it("refuses a token on the routes and answers no CORS for them", async () => {
    const t = await seed("sup-token");
    const token = await t.mint({ log: ["read"], campaign: ["read"] });
    for (const [method, path] of [["GET", "/suppressions"], ["POST", "/suppressions"], ["DELETE", "/suppressions/a%40example.com?reason=manual"]] as const) {
      const res = await call(method, path, token, ORIGIN, method === "POST" ? { email: "x@example.com" } : undefined);
      expect(res.status).toBe(403);
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
    }
    const pre = await SELF.fetch("https://relay.test/api/v1/suppressions", { method: "OPTIONS", headers: { origin: ORIGIN } });
    expect(pre.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("a key lifts only its own app's blocks", () => {
  const del = (email: string, key: string) => call("DELETE", `/suppressions/${encodeURIComponent(email)}?reason=manual`, key);

  it("answers 403 for another app's block and for an ownerless one, and 204 for its own", async () => {
    const t = await seed("sup-owner");
    const keyB = (await createApiKey(env, { workspaceId: t.ws.id, appId: t.appB, name: "kb" })).secret;
    await call("POST", "/suppressions", t.keyA, undefined, { email: "mine@x.com" });
    await call("POST", "/suppressions", t.keyA, undefined, { email: "shared@x.com" });
    await call("POST", "/suppressions", keyB, undefined, { email: "shared@x.com" });
    expect((await del("mine@x.com", keyB)).status).toBe(403);
    expect((await del("shared@x.com", t.keyA)).status).toBe(403);
    expect((await del("shared@x.com", keyB)).status).toBe(403);
    expect((await del("mine@x.com", t.keyA)).status).toBe(204);
  });
});
