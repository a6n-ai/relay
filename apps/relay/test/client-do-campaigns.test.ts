import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { SesEventJob } from "../src/core/ses-events";
import { ensureWorkspaceProfile } from "../src/core/workspace-profile";
import { securityDb } from "../src/db/security/client";
import { workspace } from "../src/db/security/schema";
import { applyMigrations, seedVerifiedSender } from "./migrate";

beforeAll(async () => {
  await applyMigrations();
});

const stubFor = (ws: string) => env.CLIENT.get(env.CLIENT.idFromName(ws));
const DAY = 86_400_000;

const refused = (call: Promise<unknown>) => call.then(() => "resolved", (e: Error) => e.message);

describe("campaign drafts in the workspace DO", () => {
  it("creates a draft, then updates its segments from the same app", async () => {
    const ws = "ws_camp_update";
    const stub = stubFor(ws);
    const campaign = ((await stub.createCampaign(ws, "app_1", "Spring")) as { id: string });
    const list = await stub.createSegment(ws, "app_1", { name: "L", consentSource: "express_optin" });
    const updated = await stub.updateCampaign(ws, campaign.id, { segmentIds: [list.id], subject: "Hi" });
    expect(updated).toMatchObject({ status: "draft", segmentIds: [list.id], subject: "Hi" });
  });

  it("refuses a list that belongs to another app with unknown list", async () => {
    const ws = "ws_camp_badlist";
    const stub = stubFor(ws);
    const campaign = ((await stub.createCampaign(ws, "app_1", "C")) as { id: string });
    const other = await stub.createSegment(ws, "app_2", { name: "Other", consentSource: "express_optin" });
    expect(await refused(stub.updateCampaign(ws, campaign.id, { segmentIds: [other.id] }))).toBe("unknown segment");
  });

  it("refuses to edit a campaign that is no longer a draft", async () => {
    const ws = "ws_camp_notdraft";
    const stub = stubFor(ws);
    await runInDurableObject(stub, (_instance, state) => {
      state.storage.sql.exec(
        "INSERT INTO campaign (id, app_id, name, status, created_at, updated_at) VALUES ('cmp_scheduled002', 'app_1', 'S', 'scheduled', 1, 1)",
      );
    });
    expect(await refused(stub.updateCampaign(ws, "cmp_scheduled002", { name: "Renamed" }))).toBe("campaign not editable");
    expect(await stub.getCampaign(ws, "cmp_scheduled002")).toMatchObject({ status: "scheduled", name: "S" });
  });

  it("files a sent campaign under a section and tags, lower-cases and dedupes tags, and still refuses other edits", async () => {
    const ws = "ws_camp_labels";
    const stub = stubFor(ws);
    await runInDurableObject(stub, (_instance, state) => {
      state.storage.sql.exec(
        "INSERT INTO campaign (id, app_id, name, status, created_at, updated_at) VALUES ('cmp_sentlabel001', 'app_1', 'Closure', 'sent', 1, 1)",
      );
    });
    expect(await stub.getCampaign(ws, "cmp_sentlabel001")).toMatchObject({ section: null, tags: [] });
    const filed = await stub.updateCampaign(ws, "cmp_sentlabel001", { section: "  Delivery notices ", tags: ["Holiday", "holiday", " closure "] });
    expect(filed).toMatchObject({ status: "sent", section: "Delivery notices", tags: ["holiday", "closure"] });
    expect(await stub.updateCampaign(ws, "cmp_sentlabel001", { section: "  " })).toMatchObject({ section: null, tags: ["holiday", "closure"] });
    expect(await refused(stub.updateCampaign(ws, "cmp_sentlabel001", { section: "X", name: "Renamed" }))).toBe("campaign not editable");
    const [row] = (await stub.listCampaigns(ws, undefined, "app_1")).rows;
    expect(row).toMatchObject({ id: "cmp_sentlabel001", tags: ["holiday", "closure"] });
  });

  it("counts a member on two segments once, and a suppressed member as suppressed", async () => {
    const ws = "ws_camp_preview";
    const stub = stubFor(ws);
    const first = await stub.createSegment(ws, "app_1", { name: "A", consentSource: "express_optin" });
    const second = await stub.createSegment(ws, "app_1", { name: "B", consentSource: "express_optin" });
    await stub.addMember(ws, first.id, { email: "a@x.com" });
    await stub.addMember(ws, first.id, { email: "b@x.com" });
    await stub.addMember(ws, second.id, { email: "a@x.com" });
    expect(await stub.previewAudience(ws, "app_1", [first.id, second.id], null)).toEqual({
      members: 2,
      suppressed: 0,
      lapsed: 0,
      sendable: 2,
    });
    await stub.addSuppression(ws, "b@x.com", "manual", "marketing");
    expect(await stub.previewAudience(ws, "app_1", [first.id, second.id], null)).toMatchObject({ suppressed: 1, sendable: 1 });
  });

  it("counts a per-domain opt-out as suppressed only for that sending domain", async () => {
    const ws = "ws_camp_optout";
    const stub = stubFor(ws);
    const list = await stub.createSegment(ws, "app_1", { name: "A", consentSource: "express_optin" });
    await stub.addMember(ws, list.id, { email: "o@x.com" });
    await runInDurableObject(stub, (_instance, state) => {
      state.storage.sql.exec("INSERT INTO marketing_optout (email, domain, created_at) VALUES ('o@x.com', 'a.test', 1)");
    });
    expect(await stub.previewAudience(ws, "app_1", [list.id], "news@a.test")).toMatchObject({ suppressed: 1, sendable: 0 });
    expect(await stub.previewAudience(ws, "app_1", [list.id], "news@b.test")).toMatchObject({ suppressed: 0, sendable: 1 });
  });

  it("counts a subdomain's opt-out against its whole brand", async () => {
    const ws = "ws_camp_brand";
    const stub = stubFor(ws);
    const list = await stub.createSegment(ws, "app_1", { name: "B", consentSource: "express_optin" });
    await stub.addMember(ws, list.id, { email: "o@x.com" });
    await runInDurableObject(stub, (_instance, state) => {
      state.storage.sql.exec("INSERT INTO marketing_optout (email, domain, created_at) VALUES ('o@x.com', 'brand.co.uk', 1)");
    });
    expect(await stub.previewAudience(ws, "app_1", [list.id], "news@shop.brand.co.uk")).toMatchObject({ suppressed: 1, sendable: 0 });
    expect(await stub.previewAudience(ws, "app_1", [list.id], "news@brand-b.co.uk")).toMatchObject({ suppressed: 0, sendable: 1 });
  });

  it("applies the 730-day rule to purchase lists only", async () => {
    const ws = "ws_camp_lapse";
    const stub = stubFor(ws);
    const list = await stub.createSegment(ws, "app_1", { name: "P", consentSource: "purchase" });
    await stub.addMember(ws, list.id, { email: "old@x.com", consentAt: Date.now() - 731 * DAY });
    await stub.addMember(ws, list.id, { email: "new@x.com", consentAt: Date.now() - 729 * DAY });
    expect(await stub.previewAudience(ws, "app_1", [list.id], null)).toEqual({ members: 2, suppressed: 0, lapsed: 1, sendable: 1 });
  });

  it("pages campaign summaries at 50", async () => {
    const ws = "ws_camp_page";
    const stub = stubFor(ws);
    for (let i = 0; i < 51; i++) ((await stub.createCampaign(ws, "app_1", `C${i}`)) as { id: string });
    const first = await stub.listCampaigns(ws);
    expect(first.rows).toHaveLength(50);
    expect(first.rows[0]).not.toHaveProperty("html");
    const second = await stub.listCampaigns(ws, first.nextCursor ?? undefined);
    expect(second.rows).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
  });
});

describe("campaign list filters", () => {
  async function seedNamed(ws: string, names: string[]) {
    const stub = stubFor(ws);
    const ids: string[] = [];
    for (const n of names) ids.push(((await stub.createCampaign(ws, "app_1", n)) as { id: string }).id);
    return { stub, ids };
  }
  const names = (page: { rows: { name: string }[] }) => page.rows.map((r) => r.name).sort();

  it("matches the name case-insensitively and by status, alone or together", async () => {
    const ws = "ws_camp_filter";
    const { stub, ids } = await seedNamed(ws, ["Spring sale", "Autumn SALE", "Welcome"]);
    await runInDurableObject(stub, (_i, state) => {
      state.storage.sql.exec("UPDATE campaign SET status = 'sent' WHERE id = ?", ids[0]);
    });
    expect(names(await stub.listCampaigns(ws, undefined, "app_1", { q: "sale" }))).toEqual(["Autumn SALE", "Spring sale"]);
    expect(names(await stub.listCampaigns(ws, undefined, "app_1", { status: "sent" }))).toEqual(["Spring sale"]);
    expect(names(await stub.listCampaigns(ws, undefined, "app_1", { q: "sale", status: "draft" }))).toEqual(["Autumn SALE"]);
    expect(names(await stub.listCampaigns(ws, undefined, "app_1", { q: "nothing" }))).toEqual([]);
    expect(names(await stub.listCampaigns(ws, undefined, "app_1", {}))).toHaveLength(3);
  });

  it("keeps the cursor working with a filter", async () => {
    const ws = "ws_camp_filter_page";
    const { stub } = await seedNamed(ws, [...Array.from({ length: 51 }, (_, i) => `Promo ${i}`), "Other"]);
    const first = await stub.listCampaigns(ws, undefined, "app_1", { q: "promo" });
    expect(first.rows).toHaveLength(50);
    const second = await stub.listCampaigns(ws, first.nextCursor ?? undefined, "app_1", { q: "promo" });
    expect(second.rows).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    expect([...first.rows, ...second.rows].every((r) => r.name.startsWith("Promo"))).toBe(true);
  });

  it("treats % and _ in the search as plain characters", async () => {
    const ws = "ws_camp_filter_like";
    const { stub } = await seedNamed(ws, ["100% off", "100 off", "a_b", "axb", "back\\slash"]);
    expect(names(await stub.listCampaigns(ws, undefined, "app_1", { q: "100%" }))).toEqual(["100% off"]);
    expect(names(await stub.listCampaigns(ws, undefined, "app_1", { q: "a_b" }))).toEqual(["a_b"]);
    expect(names(await stub.listCampaigns(ws, undefined, "app_1", { q: "\\" }))).toEqual(["back\\slash"]);
  });
});

describe("campaign live counters", () => {
  const BODY = {
    subject: "Hi {{contact.first_name}}",
    html: '<p>Hi {{contact.first_name}}</p><p>{{postal_address}}</p><a href="{{unsubscribe_url}}">Unsubscribe</a>',
    text: "Hi {{contact.first_name}} {{postal_address}} {{unsubscribe_url}}",
    fromEmail: "relay@a6n.ai",
  };
  const EMAILS = ["a@x.com", "b@x.com", "c@x.com", "d@x.com", "e@x.com"];

  beforeEach(() => {
    vi.spyOn(env.SEND, "sendBatch").mockResolvedValue({ metadata: { metrics: { backlogCount: 0, backlogBytes: 0 } } } as never);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function queuedCampaign(name: string) {
    const ws = `ws_stats_${name}`;
    await securityDb(env).insert(workspace).values({ id: ws, name: ws, slug: ws });
    await seedVerifiedSender(ws);
    await ensureWorkspaceProfile(env, ws);
    const stub = stubFor(ws);
    const list = await stub.createSegment(ws, "app_1", { name: "L", consentSource: "express_optin" });
    for (const email of EMAILS) await stub.addMember(ws, list.id, { email });
    const c = ((await stub.createCampaign(ws, "app_1", "C")) as { id: string });
    await stub.updateCampaign(ws, c.id, { ...BODY, segmentIds: [list.id] });
    const scheduled = await stub.scheduleCampaign(ws, c.id, 0, "1 Main St");
    if (typeof scheduled !== "object" || !("runSeq" in scheduled)) throw new Error("not scheduled");
    expect(await stub.startCampaign(ws, c.id, scheduled.runSeq)).toBe("go");
    await stub.campaignChunk(ws, c.id, scheduled.runSeq);
    const page = await stub.listMessages(ws, { direction: "out" }, { out: true, inbound: "all" });
    const msgs = page.rows.map((r) => ({ id: r.id, email: r.toEmail! })).sort((a, b) => a.email.localeCompare(b.email));
    return { ws, stub, id: c.id, msgs, runSeq: scheduled.runSeq };
  }

  async function sentPair(name: string) {
    const c = await queuedCampaign(name);
    for (const i of [0, 1]) {
      await c.stub.claimSend(c.ws, c.msgs[i].id);
      await c.stub.markSent(c.ws, c.msgs[i].id, `ses-${i}`);
    }
    const ev = (i: number, type: SesEventJob["type"], sns: string, extra: Partial<SesEventJob> = {}): SesEventJob => ({
      workspaceId: c.ws,
      messageId: c.msgs[i].id,
      sesMessageId: `ses-${i}`,
      snsMessageId: sns,
      type,
      occurredAt: 1,
      recipients: [c.msgs[i].email],
      ...extra,
    });
    const setCounters = (set: string) => runInDurableObject(c.stub, (_i, state) => void state.storage.sql.exec(`UPDATE campaign SET ${set} WHERE id = ?`, c.id));
    // The chunk already finished the run (one page of recipients); put it back to sending, as a run still in flight would be.
    await setCounters("status = 'sending'");
    return { ...c, ev, setCounters };
  }

  it("pauses a sending campaign when complaints pass 0.08% on a real sample, and not before", async () => {
    const { ws, stub, id, ev, setCounters } = await sentPair("health-complaint");
    await stub.applySesEvents(ws, [ev(0, "Complaint", "k0")]);
    expect(await stub.getCampaign(ws, id)).toMatchObject({ status: "sending" });
    await setCounters("sent = 1000");
    await stub.applySesEvents(ws, [ev(1, "Complaint", "k1")]);
    expect(await stub.getCampaign(ws, id)).toMatchObject({ status: "paused", error: "complaint_rate_high" });
  });

  it("stops a resumed campaign that is still over the limit at its next chunk", async () => {
    const { ws, stub, id, runSeq, setCounters } = await sentPair("health-resume");
    await setCounters("sent = 1000, complained = 5");
    expect(await stub.campaignChunk(ws, id, runSeq)).toMatchObject({ state: "stopped" });
    expect(await stub.getCampaign(ws, id)).toMatchObject({ status: "paused", error: "complaint_rate_high" });
    expect(await refused(stub.resumeCampaign(ws, id))).toBe("complaint_rate_high");
  });

  it("holds new campaigns while recent campaigns are over the limit, until a super admin's override", async () => {
    const { ws, stub, setCounters } = await sentPair("health-ws");
    await setCounters("sent = 1000, complained = 5, status = 'sent'");
    const other = (await stub.createCampaign(ws, "app_1", "Split")) as { id: string };
    expect(await refused(stub.scheduleCampaign(ws, other.id, 0, "1 Main St"))).toBe("complaint_rate_high");
    expect(await stub.healthSummary(ws)).toMatchObject({ sent: 1000, complained: 5, reason: "complaint_rate_high", overrideUntil: null });

    const until = await stub.setHealthOverride(ws, true);
    expect(until).toBeGreaterThan(Date.now());
    expect(await stub.healthSummary(ws)).toMatchObject({ overrideUntil: until });
    expect(await refused(stub.scheduleCampaign(ws, other.id, 0, "1 Main St"))).toBe("resolved");

    await stub.setHealthOverride(ws, false);
    expect(await refused(stub.scheduleCampaign(ws, other.id, 0, "1 Main St"))).toBe("complaint_rate_high");
  });

  it("fails queued campaign mail at claim time while the hold is on, and sends it again under the override", async () => {
    const { ws, stub, msgs, setCounters } = await sentPair("health-claim");
    await setCounters("sent = 1000, complained = 5");
    expect(await stub.claimSend(ws, msgs[2].id)).toEqual({ kind: "skip", reason: "failed" });
    await stub.setHealthOverride(ws, true);
    expect(await stub.claimSend(ws, msgs[3].id)).toMatchObject({ kind: "send" });
  });

  it("judges a campaign that is still sending or paused on its own, without letting it dilute the window", async () => {
    const { ws, stub, id, setCounters } = await sentPair("health-old");
    const old = Date.now() - 30 * DAY;
    await setCounters(`sent = 1000, complained = 5, status = 'sent', created_at = ${old}, started_at = ${old}, finished_at = ${old}`);
    expect(await stub.healthSummary(ws)).toMatchObject({ sent: 0, reason: null });
    await setCounters("status = 'paused'");
    expect(await stub.healthSummary(ws)).toMatchObject({ sent: 0, reason: "complaint_rate_high" });
    expect(id).toBeTruthy();
  });

  it("adds up several small old live campaigns that are each under the sample minimum", async () => {
    const { ws, stub, id, setCounters } = await sentPair("health-small");
    const old = Date.now() - 30 * DAY;
    await setCounters(`sent = 150, complained = 1, status = 'paused', created_at = ${old}, started_at = ${old}, finished_at = ${old}`);
    await runInDurableObject(stub, (_i, state) => {
      state.storage.sql.exec(
        `INSERT INTO campaign (id, app_id, name, status, sent, complained, created_at, started_at, updated_at) VALUES ('cmp_smalllive002', 'app_1', 'B', 'paused', 150, 1, ${old}, ${old}, ${old})`,
      );
    });
    expect(await stub.healthSummary(ws)).toMatchObject({ reason: "complaint_rate_high" });
    expect(id).toBeTruthy();
  });

  it("pauses when bounces pass 4%, and keeps sending at exactly 4%", async () => {
    const { ws, stub, id, ev, setCounters } = await sentPair("health-bounce");
    await setCounters("sent = 1000, bounced = 39");
    await stub.applySesEvents(ws, [ev(0, "Bounce", "b0", { bounceType: "Transient" })]);
    expect(await stub.getCampaign(ws, id)).toMatchObject({ status: "sending" });
    await stub.applySesEvents(ws, [ev(1, "Bounce", "b1", { bounceType: "Transient" })]);
    expect(await stub.getCampaign(ws, id)).toMatchObject({ status: "paused", error: "bounce_rate_high" });
  });

  it("bumps each counter once per message and matches a recount", async () => {
    const { ws, stub, id, msgs } = await queuedCampaign("main");
    for (const i of [0, 1, 2, 3]) {
      expect(await stub.claimSend(ws, msgs[i].id)).toMatchObject({ kind: "send" });
      expect(await stub.markSent(ws, msgs[i].id, `ses-${i}`)).toBe(true);
    }
    expect(await stub.markSent(ws, msgs[0].id, "ses-0")).toBe(false);

    const ev = (i: number, type: SesEventJob["type"], sns: string, extra: Partial<SesEventJob> = {}): SesEventJob => ({
      workspaceId: ws,
      messageId: msgs[i].id,
      sesMessageId: `ses-${i}`,
      snsMessageId: sns,
      type,
      occurredAt: 1,
      recipients: [msgs[i].email],
      ...extra,
    });
    await stub.applySesEvents(ws, [
      ev(0, "Delivery", "d0"),
      ev(1, "Delivery", "d1"),
      ev(2, "Delivery", "d2"),
      ev(0, "Delivery", "d0"),
      ev(0, "Open", "o1"),
      ev(0, "Open", "o2"),
      ev(0, "Click", "c1", { link: "https://x.test" }),
      ev(3, "Bounce", "b3", { bounceType: "Permanent" }),
      ev(1, "Complaint", "k1"),
    ]);
    await stub.setPreferences(ws, msgs[0].id, "stop");
    await stub.setPreferences(ws, msgs[0].id, "stop");
    await stub.markSendFailed(ws, msgs[4].id, "boom", true);

    const expected = {
      total: 5,
      sent: 4,
      delivered: 3,
      opened: 1,
      clicked: 1,
      bounced: 1,
      complained: 1,
      unsubscribed: 1,
      queued: 0,
      failed: 1,
      suppressed: 0,
    };
    expect(await stub.campaignStats(ws, id)).toEqual(expected);
    const recount = await stub.recountCampaign(ws, id);
    expect(recount?.before).toEqual(expected);
    expect(recount?.after).toEqual(expected);
  });

  it("a lapsed claim's failure does not repaint a row suppressed meanwhile, nor move a counter", async () => {
    const { ws, stub, id, msgs } = await queuedCampaign("lapse");
    await stub.addSuppression(ws, EMAILS[1], "manual", "marketing");
    expect(await stub.claimSend(ws, msgs[1].id)).toMatchObject({ kind: "skip", reason: "suppressed" });
    const before = await stub.campaignStats(ws, id);

    await stub.markSendFailed(ws, msgs[1].id, "lapsed lease", true);

    expect(await stub.getMessage(ws, msgs[1].id)).toMatchObject({ status: "suppressed" });
    expect(await stub.campaignStats(ws, id)).toEqual(before);
    expect(before).toMatchObject({ queued: 4, suppressed: 1, failed: 0 });
  });

  it("recount reports drift, rewrites the row, and campaignStats reads the true value", async () => {
    const { ws, stub, id } = await queuedCampaign("drift");
    await runInDurableObject(stub, (_instance, state) => state.storage.sql.exec("UPDATE campaign SET queued = 0 WHERE id = ?", id));
    const recount = await stub.recountCampaign(ws, id);
    expect(recount?.before).toMatchObject({ queued: 0, total: 0 });
    expect(recount?.after).toMatchObject({ queued: 5, total: 5 });
    expect(await stub.campaignStats(ws, id)).toMatchObject({ queued: 5 });
  });

  it("moves a claim-time suppression from queued to suppressed, and ignores non-campaign mail", async () => {
    const { ws, stub, id, msgs } = await queuedCampaign("suppress");
    await stub.addSuppression(ws, msgs[0].email, "manual", "marketing");
    expect(await stub.claimSend(ws, msgs[0].id)).toEqual({ kind: "skip", reason: "suppressed" });
    expect(await stub.campaignStats(ws, id)).toMatchObject({ queued: 4, suppressed: 1, total: 5 });

    await runInDurableObject(stub, (_instance, state) =>
      state.storage.sql.exec(
        "INSERT INTO message (id, app_id, direction, stream, status, event, from_email, from_name, ses_region, to_email, subject, attempts, opens, clicks, created_at, updated_at) VALUES ('msg_plain', 'app_1', 'out', 'transactional', 'queued', 'transactional', 'relay@a6n.ai', 'A', 'ap-south-1', 'z@x.com', 'S', 0, 0, 0, 0, 0)",
      ),
    );
    expect(await stub.claimSend(ws, "msg_plain")).toMatchObject({ kind: "send" });
    expect(await stub.markSent(ws, "msg_plain", "ses-plain")).toBe(true);
    expect(await stub.campaignStats(ws, id)).toMatchObject({ queued: 4, suppressed: 1, sent: 0, total: 5 });
  });

  it("returns null for an unknown campaign", async () => {
    const stub = stubFor("ws_stats_unknown");
    expect(await stub.campaignStats("ws_stats_unknown", "cmp_nope000000000")).toBeNull();
    expect(await stub.recountCampaign("ws_stats_unknown", "cmp_nope000000000")).toBeNull();
  });
});
