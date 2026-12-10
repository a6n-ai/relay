import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { clientFor } from "../src/do/client";
import { securityDb } from "../src/db/security/client";
import { app, member, user, workspace } from "../src/db/security/schema";
import { createApiKey } from "../src/services/api-keys";
import { setEmbedOrigins } from "../src/services/embed-origins";
import { mintSession } from "../src/services/embed-sessions";
import type { KeyPrincipal } from "../src/services/principal";
import { newId } from "../src/shared/ids";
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

type Row = { appId: string; direction?: "in" | "out"; status?: string; toEmail: string; createdAt: number };

async function rows(workspaceId: string, list: Row[]): Promise<string[]> {
  const ids: string[] = [];
  await runInDurableObject(clientFor(env, workspaceId), (_i, state) => {
    for (const r of list) {
      const id = newId("msg");
      ids.push(id);
      state.storage.sql.exec(
        "INSERT INTO message (id, app_id, direction, stream, status, from_email, to_email, subject, created_at, updated_at) VALUES (?, ?, ?, 'transactional', ?, 'from@example.com', ?, 'Hi', ?, ?)",
        id, r.appId, r.direction ?? "out", r.status ?? "sent", r.toEmail, r.createdAt, r.createdAt,
      );
    }
  });
  return ids;
}

const get = (path: string, bearer: string, origin?: string) =>
  SELF.fetch(`https://relay.test/api/v1${path}`, { headers: { authorization: `Bearer ${bearer}`, ...(origin ? { origin } : {}) } });

type Page = { data: { toEmail: string; appId: string; direction: string }[]; nextCursor: string | null };

describe("GET /api/v1/messages", () => {
  it("lists only the token's app, outbound, under log.read", async () => {
    const t = await seed("msg-list");
    await rows(t.ws.id, [
      { appId: t.appA, toEmail: "a1@example.com", createdAt: 1000 },
      { appId: t.appA, direction: "in", toEmail: "in@example.com", createdAt: 1001 },
      { appId: t.appB, toEmail: "b1@example.com", createdAt: 1002 },
    ]);
    const res = await get("/messages", await t.mint({ log: ["read"] }), ORIGIN);
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    const body = (await res.json()) as Page;
    expect(body.data.map((m) => m.toEmail)).toEqual(["a1@example.com"]);
    expect(body.data.every((m) => m.appId === t.appA && m.direction === "out")).toBe(true);
  });

  it("keeps inbound mail out of a token's reach on the detail route too", async () => {
    const t = await seed("msg-detail-in");
    const [outId, inId] = await rows(t.ws.id, [
      { appId: t.appA, toEmail: "o@example.com", createdAt: 1000 },
      { appId: t.appA, direction: "in", toEmail: "in@example.com", createdAt: 1001 },
    ]);
    const token = await t.mint({ log: ["read"] });
    expect((await get(`/messages/${outId}`, token, ORIGIN)).status).toBe(200);
    expect((await get(`/messages/${inId}`, token, ORIGIN)).status).toBe(404);
    expect((await get(`/messages/${inId}`, t.keyA)).status).toBe(200);
  });

  it("refuses a token without log.read", async () => {
    const t = await seed("msg-grant");
    expect((await get("/messages", await t.mint({ campaign: ["read"] }), ORIGIN)).status).toBe(403);
  });

  it("lets an rk_ key list the same rows", async () => {
    const t = await seed("msg-key");
    await rows(t.ws.id, [{ appId: t.appA, toEmail: "k1@example.com", createdAt: 1000 }]);
    const res = await get("/messages", t.keyA);
    expect(res.status).toBe(200);
    expect(((await res.json()) as Page).data.map((m) => m.toEmail)).toEqual(["k1@example.com"]);
  });

  it("filters by status and email, and refuses an unknown status", async () => {
    const t = await seed("msg-filter");
    await rows(t.ws.id, [
      { appId: t.appA, toEmail: "ok@example.com", createdAt: 1000 },
      { appId: t.appA, status: "failed", toEmail: "bad@example.com", createdAt: 1001 },
    ]);
    const token = await t.mint({ log: ["read"] });
    const failed = (await (await get("/messages?status=failed", token, ORIGIN)).json()) as Page;
    expect(failed.data.map((m) => m.toEmail)).toEqual(["bad@example.com"]);
    const byEmail = (await (await get("/messages?email=OK@example.com", token, ORIGIN)).json()) as Page;
    expect(byEmail.data.map((m) => m.toEmail)).toEqual(["ok@example.com"]);
    expect((await get("/messages?status=nope", token, ORIGIN)).status).toBe(400);
  });

  it("round-trips the cursor and refuses a bad one", async () => {
    const t = await seed("msg-cursor");
    await rows(t.ws.id, Array.from({ length: 60 }, (_, i) => ({ appId: t.appA, toEmail: `c${i}@example.com`, createdAt: 1000 + i })));
    const token = await t.mint({ log: ["read"] });
    const first = (await (await get("/messages", token, ORIGIN)).json()) as Page;
    expect(first.data).toHaveLength(50);
    expect(first.nextCursor).not.toBeNull();
    const second = (await (await get(`/messages?cursor=${encodeURIComponent(first.nextCursor as string)}`, token, ORIGIN)).json()) as Page;
    expect(second.data).toHaveLength(10);
    expect(second.nextCursor).toBeNull();
    expect((await get("/messages?cursor=x", token, ORIGIN)).status).toBe(400);
  });
});
