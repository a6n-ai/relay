import { env } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { memoryOtpMailer } from "../src/auth/otp-mailer";
import { coreDb } from "../src/db/core/client";
import { accessRequest } from "../src/db/core/schema";
import { securityDb } from "../src/db/security/client";
import { user } from "../src/db/security/schema";
import { decideAccessRequest, listAccessRequests, submitAccessRequest } from "../src/services/access-requests";
import { applyMigrations } from "./migrate";

const OWNER = "owner@a6n.test";
const withOwner = { ...env, ACCESS_NOTIFY_EMAIL: OWNER } as typeof env;
const ADMIN = { userId: "usr_ops_test" };
const person = (email: string) => ({ name: "Asha Rao", email, company: "Rao Foods", country: "IN", useCase: "Order receipts" });

beforeAll(async () => {
  await applyMigrations();
}, 120_000);

describe("access requests", () => {
  it("saves a request, lowercases the email, tells the owner, and ignores a second ask from the same email", async () => {
    await submitAccessRequest(withOwner, person("  Asha@Rao.TEST "));
    await submitAccessRequest(withOwner, { ...person("asha@rao.test"), company: "Other" });
    const rows = (await listAccessRequests(env)).filter((r) => r.email === "asha@rao.test");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "pending", company: "Rao Foods", country: "IN" });
    expect(memoryOtpMailer.lastOtp(OWNER)).toContain("asha@rao.test");
  });

  it("approving creates the sign-in account once and emails the sign-in link; declining sends nothing", async () => {
    await submitAccessRequest(env, person("yes@ok.test"));
    await submitAccessRequest(env, person("no@ok.test"));
    const id = async (email: string) => (await coreDb(env).select().from(accessRequest).where(eq(accessRequest.email, email)))[0]!.id;

    await decideAccessRequest(env, ADMIN, await id("yes@ok.test"), "approved");
    expect(memoryOtpMailer.lastOtp("yes@ok.test")).toBe(`${env.BETTER_AUTH_URL}/sign-in`);
    const made = await securityDb(env).select({ role: user.role }).from(user).where(eq(user.email, "yes@ok.test"));
    expect(made).toHaveLength(1);
    expect(made[0]?.role).toBe("user");

    await decideAccessRequest(env, ADMIN, await id("yes@ok.test"), "approved");
    expect(await securityDb(env).select().from(user).where(eq(user.email, "yes@ok.test"))).toHaveLength(1);

    await decideAccessRequest(env, ADMIN, await id("no@ok.test"), "declined");
    expect(memoryOtpMailer.lastOtp("no@ok.test")).toBeUndefined();
    expect((await coreDb(env).select().from(accessRequest).where(eq(accessRequest.email, "no@ok.test")))[0]).toMatchObject({ status: "declined", decidedBy: ADMIN.userId });
    await expect(decideAccessRequest(env, ADMIN, "req_missing", "approved")).rejects.toThrow("not found");
  });

  it("refuses a country Relay does not serve", async () => {
    await expect(submitAccessRequest(env, { ...person("x@fr.test"), country: "FR" })).rejects.toThrow("invalid country");
  });

  it("stops a flood: after 40 requests in an hour the form says busy", async () => {
    let busy = false;
    for (let i = 0; i < 60 && !busy; i++) {
      busy = await submitAccessRequest(env, person(`flood${i}@x.test`)).then(() => false, (e: Error) => e.message === "access_busy");
    }
    expect(busy).toBe(true);
  });
});
