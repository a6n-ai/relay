import { env } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { securityDb } from "../src/db/security/client";
import { app, embedSession, member, securityAudit, user, workspace } from "../src/db/security/schema";
import { createApiKey, deleteApiKey, revokeApiKey } from "../src/services/api-keys";
import { mintSession, pruneExpiredSessions, resolveSession } from "../src/services/embed-sessions";
import { setEmbedOrigins } from "../src/services/embed-origins";
import type { KeyPrincipal } from "../src/services/principal";
import { applyMigrations } from "./migrate";

const ORIGIN = "https://staff.example.test";
const SUBJECT = { id: "staff-1", name: "Sam" };

beforeAll(async () => {
  await applyMigrations();
});

async function seed(slug: string) {
  const db = securityDb(env);
  const [ws] = await db.insert(workspace).values({ name: slug, slug }).returning();
  const [owner] = await db.insert(user).values({ name: slug, email: `${slug}@owner.test` }).returning();
  await db.insert(member).values({ organizationId: ws.id, userId: owner.id, role: "owner" });
  const [a] = await db.insert(app).values({ workspaceId: ws.id, name: "one", slug: "one" }).returning();
  await setEmbedOrigins(env, { workspaceId: ws.id, appId: null, userId: owner.id, keyId: null }, a.id, [ORIGIN]);
  const key = await createApiKey(env, { workspaceId: ws.id, appId: a.id, name: "k" });
  const p: KeyPrincipal = { workspaceId: ws.id, appId: a.id, userId: null, keyId: key.id };
  return { ws, appId: a.id, key, p };
}

const input = { subject: SUBJECT, grants: { campaign: ["read"] } as const, origin: ORIGIN };
const rows = (workspaceId: string) => securityDb(env).select().from(embedSession).where(eq(embedSession.workspaceId, workspaceId));

describe("mintSession and resolveSession", () => {
  it("mints an rs_ token that resolves to its principal", async () => {
    const { ws, appId, p } = await seed("es-ok");
    const { token, expiresAt } = await mintSession(env, p, input);
    expect(token).toMatch(/^rs_[A-Za-z0-9_-]{40,}$/);
    expect(expiresAt - Date.now()).toBeGreaterThan(9 * 60_000);
    expect(expiresAt - Date.now()).toBeLessThanOrEqual(10 * 60_000);
    const resolved = await resolveSession(env, token);
    expect(resolved).toMatchObject({
      workspaceId: ws.id,
      appId,
      keyId: p.keyId,
      userId: null,
      subject: SUBJECT,
      origin: ORIGIN,
      grants: [{ campaign: ["read"] }],
    });
    expect(resolved?.tokenId).toBeTruthy();
  });

  it("stores only a hash and audits without the token", async () => {
    const { ws, p } = await seed("es-hash");
    const { token } = await mintSession(env, p, input);
    const stored = await rows(ws.id);
    expect(stored).toHaveLength(1);
    expect(stored[0].tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(Object.values(stored[0]).map(String)).not.toContain(token);
    expect(JSON.stringify(stored)).not.toContain(token);
    const audits = await securityDb(env).select().from(securityAudit).where(eq(securityAudit.workspaceId, ws.id));
    expect(audits.some((a) => a.action === "embed_session.mint")).toBe(true);
    expect(JSON.stringify(audits)).not.toContain(token);
  });

  it("clamps ttl to 30 minutes and refuses less than 1 second", async () => {
    const { p } = await seed("es-ttl");
    const long = await mintSession(env, p, { ...input, ttlSeconds: 99_999 });
    expect(long.expiresAt - Date.now()).toBeLessThanOrEqual(30 * 60_000);
    expect(long.expiresAt - Date.now()).toBeGreaterThan(29 * 60_000);
    await expect(mintSession(env, p, { ...input, ttlSeconds: 0 })).rejects.toThrow();
    await expect(mintSession(env, p, { ...input, ttlSeconds: -5 })).rejects.toThrow();
  });

  it.each([
    ["member create", { member: ["create"] }],
    ["campaign delete", { campaign: ["delete"] }],
    ["unknown resource", { nothing: ["read"] }],
    ["webhook read", { webhook: ["read"] }],
    ["empty", {}],
  ])("refuses grants outside the allowlist: %s and writes no row", async (label, grants) => {
    const { ws, p } = await seed(`es-grants-${label.replace(/\W/g, "")}`);
    await expect(mintSession(env, p, { ...input, grants: grants as never })).rejects.toThrow();
    expect(await rows(ws.id)).toHaveLength(0);
  });

  it("refuses an origin that is not registered and writes no row", async () => {
    const { ws, p } = await seed("es-origin");
    await expect(mintSession(env, p, { ...input, origin: "https://evil.example.test" })).rejects.toThrow();
    expect(await rows(ws.id)).toHaveLength(0);
  });

  it("refuses an empty or oversized subject id", async () => {
    const { ws, p } = await seed("es-subject");
    await expect(mintSession(env, p, { ...input, subject: { id: "" } })).rejects.toThrow();
    await expect(mintSession(env, p, { ...input, subject: { id: "x".repeat(201) } })).rejects.toThrow();
    expect(await rows(ws.id)).toHaveLength(0);
  });

  it("resolves null once the token has expired", async () => {
    const { ws, p } = await seed("es-expired");
    const { token } = await mintSession(env, p, input);
    await securityDb(env).update(embedSession).set({ expiresAt: Date.now() - 1 }).where(eq(embedSession.workspaceId, ws.id));
    expect(await resolveSession(env, token)).toBeNull();
  });

  it("resolves null after the parent key is revoked or deleted", async () => {
    const a = await seed("es-revoke");
    const t1 = await mintSession(env, a.p, input);
    expect(await resolveSession(env, t1.token)).not.toBeNull();
    await revokeApiKey(env, a.ws.id, a.key.id);
    expect(await resolveSession(env, t1.token)).toBeNull();

    const b = await seed("es-delete");
    const t2 = await mintSession(env, b.p, input);
    await deleteApiKey(env, b.ws.id, b.key.id);
    expect(await resolveSession(env, t2.token)).toBeNull();
  });

  it("resolves null once the origin is removed from the app's registry", async () => {
    const { ws, appId, p } = await seed("es-origin-gone");
    const { token } = await mintSession(env, p, input);
    expect(await resolveSession(env, token)).not.toBeNull();
    const owner = { workspaceId: ws.id, appId: null, userId: "owner", keyId: null };
    await setEmbedOrigins(env, owner, appId, []);
    expect(await resolveSession(env, token)).toBeNull();
  });

  it("resolves null for a suspended workspace", async () => {
    const { ws, p } = await seed("es-suspended");
    const { token } = await mintSession(env, p, input);
    await securityDb(env).update(workspace).set({ status: "suspended" }).where(eq(workspace.id, ws.id));
    expect(await resolveSession(env, token)).toBeNull();
  });

  it("resolves null for another prefix, garbage, and an unknown token", async () => {
    const { p } = await seed("es-garbage");
    const { token } = await mintSession(env, p, input);
    expect(await resolveSession(env, `rk_${token.slice(3)}`)).toBeNull();
    expect(await resolveSession(env, "rs_")).toBeNull();
    expect(await resolveSession(env, "garbage")).toBeNull();
    expect(await resolveSession(env, `rs_${"A".repeat(43)}`)).toBeNull();
  });
});

describe("pruneExpiredSessions", () => {
  it("removes only expired rows and returns the count", async () => {
    const { ws, p } = await seed("es-prune");
    const live = await mintSession(env, p, input);
    await mintSession(env, p, input);
    await securityDb(env).update(embedSession).set({ expiresAt: 1 }).where(eq(embedSession.id, (await rows(ws.id))[1].id));
    expect(await pruneExpiredSessions(env)).toBeGreaterThanOrEqual(1);
    expect(await rows(ws.id)).toHaveLength(1);
    expect(await resolveSession(env, live.token)).not.toBeNull();
  });
});
