import { env, runInDurableObject, SELF } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { unsubscribeToken } from "../src/core/unsubscribe";
import { coreDb } from "../src/db/core/client";
import { workspaceProfile } from "../src/db/core/schema";
import { securityDb } from "../src/db/security/client";
import { workspace } from "../src/db/security/schema";
import { applyMigrations, seedVerifiedSender } from "./migrate";

const HOUR = 3_600_000;
const FROM = "relay@a6n.ai";
const APP = "app_1";
const stubFor = (ws: string) => env.CLIENT.get(env.CLIENT.idFromName(ws));
const mail = { appId: APP, stream: "marketing" as const, from: FROM, to: "a@x.com", subject: "News", html: "<p>Hi</p>", text: "Hi" };
const WEEKLY = { name: "Weekly menu", description: "Every Sunday", defaultOn: true, isPublic: true };

beforeAll(async () => {
  await applyMigrations();
});
beforeEach(() => {
  vi.spyOn(env.SEND, "send").mockResolvedValue(undefined as never);
});
afterEach(() => {
  vi.restoreAllMocks();
});

async function seed(ws: string) {
  await securityDb(env).insert(workspace).values({ id: ws, name: ws, slug: ws });
  await seedVerifiedSender(ws);
  const stub = stubFor(ws);
  await stub.refreshLimits(ws);
  await coreDb(env).update(workspaceProfile).set({ physicalAddress: "1 Main St" }).where(eq(workspaceProfile.workspaceId, ws));
  await stub.refreshLimits(ws);
  return stub;
}
const sql = <T>(ws: string, query: string, ...bind: unknown[]) =>
  runInDurableObject(stubFor(ws), (_i, state) => state.storage.sql.exec(query, ...bind).toArray() as T[]);
const link = async (ws: string, messageId: string) => `https://relay.test/u/${await unsubscribeToken(env.UNSUBSCRIBE_SECRET, ws, messageId)}`;
const post = (url: string, fields: [string, string][]) => SELF.fetch(url, { method: "POST", body: new URLSearchParams(fields) });
const refused = (call: Promise<unknown>) => call.then(() => "resolved", (e: Error) => e.message);

describe("who receives an email with a topic", () => {
  it("follows the default until the person chooses, then their choice", async () => {
    const ws = "wsp_topic_rule";
    const stub = await seed(ws);
    const on = await stub.createTopic(ws, APP, WEEKLY);
    const off = await stub.createTopic(ws, APP, { ...WEEKLY, name: "Beta", defaultOn: false });
    const status = async (topicId: string | null, stream: "marketing" | "transactional" = "marketing") => (await stub.send(ws, { ...mail, topicId, stream })).status;

    expect(await status(on.id)).toBe("queued");
    expect(await status(off.id)).toBe("suppressed");
    expect(await status(null)).toBe("queued");

    const { messageId } = await stub.send(ws, { ...mail, topicId: on.id });
    await stub.setPreferences(ws, messageId, [off.id]);
    expect(await status(on.id)).toBe("suppressed");
    expect(await status(off.id)).toBe("queued");
    expect(await status(null)).toBe("queued");
    expect(await status(on.id, "transactional")).toBe("queued");

    await stub.setPreferences(ws, messageId, "stop");
    for (const topic of [on.id, off.id, null]) expect(await status(topic)).toBe("suppressed");
  });

  it("counts a choice made after the email was queued", async () => {
    const ws = "wsp_topic_late";
    const stub = await seed(ws);
    const topic = await stub.createTopic(ws, APP, WEEKLY);
    const { messageId } = await stub.send(ws, { ...mail, topicId: topic.id });
    await stub.setPreferences(ws, messageId, []);
    await stub.claimSend(ws, messageId);
    expect(await sql(ws, "SELECT status FROM message WHERE id = ?", messageId)).toEqual([{ status: "suppressed" }]);
  });

  it("covers campaigns to a list, and the preview agrees", async () => {
    const ws = "wsp_topic_campaign";
    const stub = await seed(ws);
    const topic = await stub.createTopic(ws, APP, WEEKLY);
    const list = await stub.createSegment(ws, APP, { name: "L", consentSource: "express_optin" });
    for (const email of ["a@x.com", "b@x.com"]) await stub.addMember(ws, list.id, { email });
    const { messageId } = await stub.send(ws, { ...mail, topicId: topic.id });
    await stub.setPreferences(ws, messageId, []);
    expect(await stub.previewAudience(ws, APP, [list.id], FROM, topic.id)).toMatchObject({ suppressed: 1, sendable: 1 });
    expect(await stub.previewAudience(ws, APP, [list.id], FROM)).toMatchObject({ suppressed: 0, sendable: 2 });

    const campaign = (await stub.createCampaign(ws, APP, "C")) as { id: string };
    const saved = await stub.updateCampaign(ws, campaign.id, { fromEmail: FROM, segmentIds: [list.id], topicId: topic.id, subject: "Hi", html: "<p>Hi</p>" });
    expect(saved.topicId).toBe(topic.id);
    await sql(ws, "UPDATE campaign SET status = 'sending', run_seq = 1 WHERE id = ?", campaign.id);
    await stub.campaignChunk(ws, campaign.id, 1);
    expect(await sql(ws, "SELECT to_email AS e, status, topic_id AS t FROM message WHERE campaign_id = ? ORDER BY to_email", campaign.id)).toEqual([
      { e: "a@x.com", status: "suppressed", t: topic.id },
      { e: "b@x.com", status: "queued", t: topic.id },
    ]);
  });

  it("refuses another app's topic, and deleting one that is in use", async () => {
    const ws = "wsp_topic_owner";
    const stub = await seed(ws);
    const other = await stub.createTopic(ws, "app_2", WEEKLY);
    const mine = await stub.createTopic(ws, APP, WEEKLY);
    const campaign = (await stub.createCampaign(ws, APP, "C")) as { id: string };
    expect(await refused(stub.updateCampaign(ws, campaign.id, { topicId: other.id }))).toContain("unknown topic");
    await stub.updateCampaign(ws, campaign.id, { topicId: mine.id });
    expect(await refused(stub.deleteTopic(ws, mine.id))).toContain("topic in use");
    await stub.updateCampaign(ws, campaign.id, { topicId: null });
    expect(await refused(stub.deleteTopic(ws, mine.id))).toBe("resolved");
  });
});

describe("the page behind the link", () => {
  it("lists the email's topic first, hides private ones, and changes nothing when opened", async () => {
    const ws = "wsp_topic_page";
    const stub = await seed(ws);
    await stub.createTopic(ws, APP, { ...WEEKLY, name: "A <b>news</b>" });
    await stub.createTopic(ws, APP, { ...WEEKLY, name: "Secret", defaultOn: false, isPublic: false });
    const mine = await stub.createTopic(ws, APP, { ...WEEKLY, name: "Zebra" });
    const { messageId } = await stub.send(ws, { ...mail, topicId: mine.id });
    const res = await SELF.fetch(await link(ws, messageId));
    const html = await res.text();
    expect(html.indexOf("Zebra")).toBeLessThan(html.indexOf("A &#60;b&#62;news"));
    expect(html).not.toContain("Secret");
    expect(html).not.toContain("a@x.com");
    expect(html).toContain("Unsubscribe from everything");
    expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(await sql(ws, "SELECT (SELECT count(*) FROM topic_choice) + (SELECT count(*) FROM marketing_optout) AS n")).toEqual([{ n: 0 }]);
  });

  it("saves choices, counts the campaign once, and Undo puts back only the last press", async () => {
    const ws = "wsp_topic_undo";
    const stub = await seed(ws);
    const [one, two] = [await stub.createTopic(ws, APP, WEEKLY), await stub.createTopic(ws, APP, { ...WEEKLY, name: "Offers" })];
    const campaign = (await stub.createCampaign(ws, APP, "C")) as { id: string };
    const { messageId } = await stub.send(ws, { ...mail, topicId: one.id, campaignId: campaign.id });
    const url = await link(ws, messageId);
    const on = async () => (await stub.preferences(ws, messageId))!.topics.filter((t) => t.subscribed).map((t) => t.name);
    const left = () => sql(ws, "SELECT unsubscribed AS n FROM campaign WHERE id = ?", campaign.id);

    await post(url, [["action", "save"], ["topic", one.id]]);
    expect(await on()).toEqual(["Weekly menu"]);
    expect(await left()).toEqual([{ n: 0 }]);

    const saved = await post(url, [["action", "save"]]);
    expect(await saved.text()).toContain("Your choices are saved.");
    expect(await on()).toEqual([]);
    expect(await left()).toEqual([{ n: 1 }]);

    // The same press again must not replace what Undo puts back.
    await post(url, [["action", "save"]]);
    expect(await (await post(url, [["action", "undo"]])).text()).toContain("undone");
    expect(await on()).toEqual(["Weekly menu"]);
    expect(await left()).toEqual([{ n: 0 }]);
    expect(await (await post(url, [["action", "undo"]])).text()).toContain("can no longer be undone");
    expect(two.id).toBeTruthy();
  });

  it("never lifts an older unsubscribe through Undo or a stale page, only through Subscribe again", async () => {
    const ws = "wsp_topic_older";
    const stub = await seed(ws);
    const topic = await stub.createTopic(ws, APP, WEEKLY);
    const first = await stub.send(ws, { ...mail, topicId: topic.id });
    const second = await stub.send(ws, { ...mail, topicId: topic.id });
    await post(await link(ws, first.messageId), [["List-Unsubscribe", "One-Click"]]);
    const url = await link(ws, second.messageId);

    expect(await (await post(url, [["action", "stop"]])).text()).not.toContain(">Undo<");
    await post(url, [["action", "undo"]]);
    await post(url, [["action", "save"], ["topic", topic.id]]);
    expect((await stub.send(ws, mail)).status).toBe("suppressed");

    expect(await (await SELF.fetch(url)).text()).toContain("Subscribe again");
    await post(url, [["action", "return"]]);
    expect((await stub.send(ws, mail)).status).toBe("queued");
    await post(url, [["action", "undo"]]);
    expect((await stub.send(ws, mail)).status).toBe("suppressed");
  });

  it("stops offering Undo after an hour", async () => {
    const ws = "wsp_topic_hour";
    const stub = await seed(ws);
    const { messageId } = await stub.send(ws, mail);
    await stub.setPreferences(ws, messageId, "stop", Date.now() - HOUR - 1000);
    expect((await stub.preferences(ws, messageId))!.canUndo).toBe(false);
    expect(await stub.undoPreferences(ws, messageId)).toBe(false);
    expect((await stub.send(ws, mail)).status).toBe("suppressed");
  });

  it("does not offer to lift a bounce or a block", async () => {
    const ws = "wsp_topic_blocked";
    const stub = await seed(ws);
    const { messageId } = await stub.send(ws, mail);
    await stub.setPreferences(ws, messageId, "stop");
    await stub.addSuppression(ws, mail.to, "bounce");
    const html = await (await SELF.fetch(await link(ws, messageId))).text();
    expect(html).toContain("You are unsubscribed.");
    expect(html).not.toContain("<form");
  });
});
