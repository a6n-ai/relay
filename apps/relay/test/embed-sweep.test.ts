import { env } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { sweepAll } from "../src/jobs/sweep-all";
import { securityDb } from "../src/db/security/client";
import { app, embedSession, member, user, workspace } from "../src/db/security/schema";
import { createApiKey, deleteApiKey } from "../src/services/api-keys";
import { setEmbedOrigins } from "../src/services/embed-origins";
import * as sessions from "../src/services/embed-sessions";
import { mintSession, resolveSession } from "../src/services/embed-sessions";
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
  const [a] = await db.insert(app).values({ workspaceId: ws.id, name: "one", slug: "one" }).returning();
  await setEmbedOrigins(env, { workspaceId: ws.id, appId: null, userId: owner.id, keyId: null }, a.id, [ORIGIN]);
  const key = await createApiKey(env, { workspaceId: ws.id, appId: a.id, name: "k" });
  const p: KeyPrincipal = { workspaceId: ws.id, appId: a.id, userId: null, keyId: key.id };
  const mint = () => mintSession(env, p, { subject: { id: "s" }, grants: { campaign: ["read"] }, origin: ORIGIN });
  return { ws, key, mint };
}
const rows = (workspaceId: string) => securityDb(env).select().from(embedSession).where(eq(embedSession.workspaceId, workspaceId));

describe("embed session cleanup", () => {
  it("sweepAll prunes expired rows and keeps live ones", async () => {
    const { ws, mint } = await seed("sw-prune");
    const live = await mint();
    await mint();
    const [, old] = await rows(ws.id);
    await securityDb(env).update(embedSession).set({ expiresAt: 1 }).where(eq(embedSession.id, old.id));
    await sweepAll(env);
    const left = await rows(ws.id);
    expect(left).toHaveLength(1);
    expect(left[0].id).not.toBe(old.id);
    expect(await resolveSession(env, live.token)).not.toBeNull();
  });

  it("still returns the sweep summary when pruning throws", async () => {
    vi.spyOn(sessions, "pruneExpiredSessions").mockRejectedValueOnce(new Error("d1 down"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await sweepAll(env)).toMatchObject({ failed: [] });
    expect(logged).toHaveBeenCalledWith("embed session prune failed", expect.anything());
    logged.mockRestore();
  });

  it("deleting the key ends its live token and removes its rows", async () => {
    const { ws, key, mint } = await seed("sw-delete");
    const { token } = await mint();
    expect(await resolveSession(env, token)).not.toBeNull();
    await deleteApiKey(env, ws.id, key.id);
    expect(await resolveSession(env, token)).toBeNull();
    expect(await rows(ws.id)).toHaveLength(0);
  });
});
