import { env } from "cloudflare:test";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { securityDb } from "../src/db/security/client";
import { app, securityAudit, workspace } from "../src/db/security/schema";
import { embedOrigins, getEmbedOrigins, setEmbedOrigins } from "../src/services/embed-origins";
import type { Principal } from "../src/services/principal";
import { applyMigrations } from "./migrate";

beforeAll(async () => {
  await applyMigrations();
});

async function seed(slug: string) {
  const db = securityDb(env);
  const [ws] = await db.insert(workspace).values({ name: slug, slug }).returning();
  const [a] = await db.insert(app).values({ workspaceId: ws.id, name: "one", slug: "one" }).returning();
  const p: Principal = { workspaceId: ws.id, appId: null, userId: null, keyId: null };
  return { ws, appId: a.id, p };
}

describe("embed origins", () => {
  it("starts empty, stores origins, and reads them back", async () => {
    const { appId, p } = await seed("eo-store");
    expect(await embedOrigins(env, appId)).toEqual([]);
    expect(await setEmbedOrigins(env, p, appId, ["https://tiffingrab.ca"])).toEqual(["https://tiffingrab.ca"]);
    expect(await embedOrigins(env, appId)).toEqual(["https://tiffingrab.ca"]);
  });

  it("normalises case and a trailing slash, and drops duplicates", async () => {
    const { appId, p } = await seed("eo-norm");
    const saved = await setEmbedOrigins(env, p, appId, ["https://TiffinGrab.ca/", "https://tiffingrab.ca", "https://app.tiffingrab.ca:8443"]);
    expect(saved).toEqual(["https://tiffingrab.ca", "https://app.tiffingrab.ca:8443"]);
  });

  it.each([
    ["http scheme", ["http://x.test"]],
    ["wildcard", ["https://*.x.test"]],
    ["path", ["https://x.test/path"]],
    ["bad port", ["https://x.test:99999"]],
    ["not a url", ["nope"]],
    ["non-string", [42]],
    ["not an array", "https://x.test"],
    ["too many", Array.from({ length: 11 }, (_, i) => `https://h${i}.x.test`)],
  ])("rejects %s", async (_label, input) => {
    const { appId, p } = await seed(`eo-bad-${_label.replace(/\W/g, "")}`);
    await setEmbedOrigins(env, p, appId, ["https://keep.x.test"]);
    await expect(setEmbedOrigins(env, p, appId, input as string[])).rejects.toThrow();
    expect(await embedOrigins(env, appId)).toEqual(["https://keep.x.test"]);
  });

  it("answers not found for an app of another workspace", async () => {
    const { appId } = await seed("eo-own-a");
    const other = await seed("eo-own-b");
    await expect(setEmbedOrigins(env, other.p, appId, ["https://x.test"])).rejects.toThrow("not found");
    expect(await embedOrigins(env, appId)).toEqual([]);
  });

  it("lists an app's origins for its own workspace only", async () => {
    const { appId, p } = await seed("eo-list-a");
    const other = await seed("eo-list-b");
    await setEmbedOrigins(env, p, appId, ["https://x.test"]);
    expect(await getEmbedOrigins(env, p, appId)).toEqual(["https://x.test"]);
    await expect(getEmbedOrigins(env, other.p, appId)).rejects.toThrow("not found");
  });

  it("audits each save", async () => {
    const { appId, p, ws } = await seed("eo-audit");
    await setEmbedOrigins(env, p, appId, ["https://x.test"]);
    const rows = await securityDb(env)
      .select()
      .from(securityAudit)
      .where(and(eq(securityAudit.workspaceId, ws.id), eq(securityAudit.action, "app.embed_origins.set")));
    expect(rows).toHaveLength(1);
    expect(rows[0].target).toBe(appId);
  });
});
