import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { requireActor } from "../src/console/actor";
import { addApp } from "../src/services/apps";
import { getOverview } from "../src/services/overview";
import { coreDb } from "../src/db/core/client";
import { sendingDomain, usageDaily } from "../src/db/core/schema";
import { utcDay } from "../src/core/usage";
import { addMember, cookieFor, createWorkspace, ORIGIN, setActive } from "./console-helpers";
import { applyMigrations } from "./migrate";

const headersFor = (cookie: string) => new Headers({ cookie });
const USAGE = { permission: { workspace: ["usage"] } } as const;
const NOV_24 = Date.UTC(2026, 10, 24);

beforeAll(async () => {
  await applyMigrations();
  await SELF.fetch(`${ORIGIN}/sign-in`);
}, 120_000);

describe("workspace overview", { timeout: 60_000 }, () => {
  it("sums this month's usage for the actor's workspace only", async () => {
    const owner = await cookieFor("ov-owner@example.com", "admin");
    const wsId = await createWorkspace(owner, "Overview Sums Co");
    const otherId = await createWorkspace(owner, "Overview Other Co");
    await setActive(owner, wsId);
    await coreDb(env)
      .insert(usageDaily)
      .values([
        { workspaceId: wsId, day: "2026-10-31", sent: 5 },
        { workspaceId: wsId, day: "2026-11-01", sent: 2, inbound: 1 },
        { workspaceId: wsId, day: "2026-11-24", sent: 3, delivered: 3 },
        { workspaceId: otherId, day: "2026-11-24", sent: 99 },
      ]);

    const actor = await requireActor(env, headersFor(owner), USAGE);
    const { usage } = await getOverview(env, actor, NOV_24);
    expect(usage).toMatchObject({ month: "2026-11", sent: 5, delivered: 3, bounced: 0, inbound: 1, quota: 10000 });
    expect(usage?.days).toEqual([
      { day: "2026-11-01", sent: 2, inbound: 1 },
      { day: "2026-11-24", sent: 3, inbound: 0 },
    ]);
  });

  it("gives each role only its own cards", async () => {
    const owner = await cookieFor("ov-perm-owner@example.com", "admin");
    const wsId = await createWorkspace(owner, "Overview Perm Co");
    await setActive(owner, wsId);
    const member = await addMember(wsId, "ov-member@example.com", "member");
    const billing = await addMember(wsId, "ov-billing@example.com", "billing");
    await coreDb(env).insert(sendingDomain).values({ workspaceId: wsId, domain: "ov-unverified.test", sesRegion: "ap-south-1" });

    const asMember = await getOverview(env, await requireActor(env, headersFor(member)), NOV_24);
    expect(asMember).toMatchObject({ usage: null, people: null, mail: { unread: 0 }, attention: { unverifiedDomains: 0, expiredInvites: 0, failedInbound: 0 } });

    const asBilling = await getOverview(env, await requireActor(env, headersFor(billing)), NOV_24);
    expect(asBilling).toMatchObject({ usage: { month: "2026-11", quota: 10000 }, mail: null, attention: null, people: null });

    const asOwner = await getOverview(env, await requireActor(env, headersFor(owner)), NOV_24);
    expect(asOwner.attention).toEqual({ unverifiedDomains: 1, expiredInvites: 0, failedInbound: 0, failedInboundMore: false });
    expect(asOwner.people).toMatchObject({ members: 3, pendingInvites: 0, personalMailboxes: 0 });
  });

  it("renders the numbers on the overview for an owner", async () => {
    const owner = await cookieFor("ov-page-owner@example.com", "admin");
    const wsId = await createWorkspace(owner, "Overview Page Co");
    await setActive(owner, wsId);
    await coreDb(env).insert(usageDaily).values({ workspaceId: wsId, day: utcDay(Date.now()), sent: 5 });

    const res = await SELF.fetch(`${ORIGIN}/`, { redirect: "manual", headers: { cookie: owner } });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("10,000");
    expect(html).toMatch(/>5</);
  });

  it("names the month and days, and shows delivery and bounce rates", async () => {
    const owner = await cookieFor("ov-rates-owner@example.com", "admin");
    const wsId = await createWorkspace(owner, "Overview Rates Co");
    await setActive(owner, wsId);
    const actor = await requireActor(env, headersFor(owner), { permission: { sending: ["write"] }, write: true });
    await addApp(env, actor, { name: "Web", slug: "web" });
    const now = Date.now();
    await coreDb(env).insert(usageDaily).values({ workspaceId: wsId, day: utcDay(now), sent: 4, delivered: 3, bounced: 1 });

    const res = await SELF.fetch(`${ORIGIN}/`, { headers: { cookie: owner } });
    // The loader data in the scripts keeps the stored dates; only what is drawn must be readable.
    const html = (await res.text()).replace(/<script[\s\S]*?<\/script>/g, "");
    const utc = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-CA", { ...options, timeZone: "UTC" }).format(now);
    expect(html).toContain(`${utc({ month: "long", year: "numeric" })} usage`);
    expect(html).toContain("Sent per day");
    expect(html).toContain(`>${utc({ month: "short", day: "numeric" })}<`);
    expect(html).not.toMatch(/>\d{4}-\d\d(-\d\d)?\b/);
    expect(html).toContain(">75%<");
    expect(html).toContain(">25%<");
  });

  it("shows no numbers to a member", async () => {
    const owner = await cookieFor("ov-page-admin@example.com", "admin");
    const wsId = await createWorkspace(owner, "Overview Member Page Co");
    await setActive(owner, wsId);
    const member = await addMember(wsId, "ov-page-member@example.com", "member");

    const res = await SELF.fetch(`${ORIGIN}/`, { redirect: "manual", headers: { cookie: member } });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain("10,000");
    expect(html).toContain("All read");
  });
});
