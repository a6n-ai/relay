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
  const keyB = await createApiKey(env, { workspaceId: ws.id, appId: b.id, name: "kb" });
  const principal: KeyPrincipal = { workspaceId: ws.id, appId: a.id, userId: null, keyId: keyA.id };
  const mint = async (grants: Record<string, string[]>) =>
    (await mintSession(env, principal, { subject: { id: "s" }, grants: grants as never, origin: ORIGIN })).token;
  return { keyA: keyA.secret, keyB: keyB.secret, mint };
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

const created = async (path: string, key: string, body: unknown): Promise<string> =>
  ((await (await call("POST", path, key, undefined, body)).json()) as { data: { id: string } }).data.id;

const makeList = (key: string) => created("/segments", key, { name: "L", consentSource: "purchase" });
const makeTemplate = (key: string) => created("/templates", key, { name: "T" });

describe("lists with a list.read token", () => {
  it("lists and gets its own app's lists with CORS, and 404s another app's list", async () => {
    const { keyA, keyB, mint } = await seed("lt-segments");
    const own = await makeList(keyA);
    const other = await makeList(keyB);
    const token = await mint({ segment: ["read"] });

    const listed = await call("GET", "/segments", token, ORIGIN);
    expect(listed.status).toBe(200);
    expect(listed.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    expect(((await listed.json()) as { data: { id: string }[] }).data.map((l) => l.id)).toEqual([own]);

    const got = await call("GET", `/segments/${own}`, token, ORIGIN);
    expect(got.status).toBe(200);
    expect(got.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    const miss = await call("GET", `/segments/${other}`, token, ORIGIN);
    expect(miss.status).toBe(404);
    expect(miss.headers.get("access-control-allow-origin")).toBe(ORIGIN);
  });

  it("refuses writes, members, import and export, and a campaign.read token", async () => {
    const { keyA, mint } = await seed("lt-segments-no");
    const id = await makeList(keyA);
    const token = await mint({ segment: ["read"] });
    const refused = [
      call("POST", "/segments", token, ORIGIN, { name: "X", consentSource: "purchase" }),
      call("PATCH", `/segments/${id}`, token, ORIGIN, { name: "X" }),
      call("DELETE", `/segments/${id}`, token, ORIGIN),
      call("GET", `/segments/${id}/members`, token, ORIGIN),
      call("POST", `/segments/${id}/members`, token, ORIGIN, { email: "a@b.test", consentSource: "purchase" }),
      call("POST", `/segments/${id}/import`, token, ORIGIN, { rows: [] }),
      call("GET", `/segments/${id}/export`, token, ORIGIN),
      call("GET", "/segments", await mint({ campaign: ["read"] }), ORIGIN),
    ];
    expect((await Promise.all(refused)).map((r) => r.status)).toEqual(Array(refused.length).fill(403));
  });

  it("answers preflight for a registered origin", async () => {
    await seed("lt-segments-pre");
    const res = await SELF.fetch("https://relay.test/api/v1/segments/lst_x", {
      method: "OPTIONS",
      headers: { origin: ORIGIN, "access-control-request-method": "GET" },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe(ORIGIN);
  });
});

describe("templates with a template.read token", () => {
  it("lists and gets its own app's templates with CORS, and 404s another app's template", async () => {
    const { keyA, keyB, mint } = await seed("lt-templates");
    const own = await makeTemplate(keyA);
    const other = await makeTemplate(keyB);
    const token = await mint({ template: ["read"] });

    const listed = await call("GET", "/templates", token, ORIGIN);
    expect(listed.status).toBe(200);
    expect(listed.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    const body = (await listed.json()) as { data: { id: string }[]; nextCursor: string | null };
    expect(body.data.map((t) => t.id)).toEqual([own]);
    expect(body.nextCursor).toBeNull();

    expect((await call("GET", `/templates/${own}`, token, ORIGIN)).status).toBe(200);
    expect((await call("GET", `/templates/${other}`, token, ORIGIN)).status).toBe(404);
  });

  it("refuses writes and sending, and a log.read token", async () => {
    const { keyA, mint } = await seed("lt-templates-no");
    const id = await makeTemplate(keyA);
    const token = await mint({ template: ["read"] });
    const refused = [
      call("POST", "/templates", token, ORIGIN, { name: "X" }),
      call("PATCH", `/templates/${id}`, token, ORIGIN, { name: "X" }),
      call("DELETE", `/templates/${id}`, token, ORIGIN),
      call("POST", "/templates/send", token, ORIGIN, {}),
      call("GET", "/templates", await mint({ log: ["read"] }), ORIGIN),
    ];
    expect((await Promise.all(refused)).map((r) => r.status)).toEqual(Array(refused.length).fill(403));
  });
});
