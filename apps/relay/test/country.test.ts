import { env } from "cloudflare:test";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { requireActor } from "../src/console/actor";
import { securityDb } from "../src/db/security/client";
import { securityAudit } from "../src/db/security/schema";
import { getCountry, setMailingCountry } from "../src/services/country";
import { cookieFor, createWorkspace, headersFor, setActive } from "./console-helpers";
import { applyMigrations } from "./migrate";

beforeAll(async () => {
  await applyMigrations();
});

async function owner(slug: string) {
  const cookie = await cookieFor(`${slug}-owner@example.com`, "user");
  const workspaceId = await createWorkspace(cookie, slug);
  await setActive(cookie, workspaceId);
  return { workspaceId, actor: await requireActor(env, headersFor(cookie)) };
}

describe("workspace country", () => {
  it("starts as Canada, changes to a launch country and records who changed it from what", async () => {
    const t = await owner("ctry-set");
    expect(await getCountry(env, t.actor)).toMatchObject({ code: "CA", currency: "CAD" });

    expect(await setMailingCountry(env, t.actor, "IN")).toMatchObject({ code: "IN", currency: "INR", marketing: "opt-in" });
    expect(await getCountry(env, t.actor)).toMatchObject({ code: "IN" });

    const rows = await securityDb(env)
      .select({ data: securityAudit.data })
      .from(securityAudit)
      .where(and(eq(securityAudit.action, "workspace.country"), eq(securityAudit.workspaceId, t.workspaceId)));
    expect(rows.map((r) => JSON.parse(r.data ?? "{}"))).toEqual([{ from: "CA", to: "IN" }]);
  });

  it("writes no audit row when the country does not change, and refuses one outside the launch list", async () => {
    const t = await owner("ctry-same");
    await setMailingCountry(env, t.actor, "CA");
    await expect(setMailingCountry(env, t.actor, "GB")).rejects.toThrow("invalid input");
    await expect(setMailingCountry(env, t.actor, "")).rejects.toThrow("invalid input");
    const rows = await securityDb(env).select().from(securityAudit).where(and(eq(securityAudit.action, "workspace.country"), eq(securityAudit.workspaceId, t.workspaceId)));
    expect(rows).toHaveLength(0);
  });
});
