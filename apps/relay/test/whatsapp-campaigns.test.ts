import { env, runInDurableObject } from "cloudflare:test";
import { beforeAll, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import type { WhatsAppSendJob } from "../src/core/jobs";
import { readDailyLimit } from "../src/core/whatsapp/connect";
import { securityDb } from "../src/db/security/client";
import { app, workspace } from "../src/db/security/schema";
import { clientFor } from "../src/do/client";
import * as schema from "../src/do/client-schema";
import { type CampaignStep, runWhatsAppCampaign } from "../src/jobs/campaign-workflow";
import { handleWhatsAppSendBatch } from "../src/jobs/whatsapp-send-consumer";
import type { KeyPrincipal, Principal } from "../src/services/principal";
import {
  cancelCampaign, createCampaign, getCampaign, listCampaigns, pauseCampaign, previewWhatsAppAudience, resumeCampaign, uploadCampaignFile,
} from "../src/services/whatsapp-campaigns";
import { listAllCampaigns } from "../src/services/campaign-list";
import { sendWhatsAppMessage } from "../src/services/whatsapp-messages";
import { addWhatsAppNumber, findWhatsAppNumber } from "../src/services/whatsapp-numbers";
import { type WhatsAppCampaignInput, whatsappCampaignSchema } from "../src/shared/whatsapp-campaign";
import { applyMigrations } from "./migrate";
import { orderShipped, storeTemplates } from "./whatsapp-template-fixture";

const offer = { ...orderShipped, id: "8001", name: "sunday_offer", category: "MARKETING", components: JSON.stringify([{ type: "BODY", text: "Hi {{1}}, 20% off." }]) };
const photo = {
  ...offer, id: "8002", name: "photo_offer",
  components: JSON.stringify([{ type: "HEADER", format: "IMAGE" }, { type: "BODY", text: "Hi {{1}}, look." }]),
};
const DAY = 24 * 60 * 60 * 1000;

beforeAll(applyMigrations, 120_000);

let batches: MockInstance<typeof env.WHATSAPP_SEND.sendBatch>;
let runs: MockInstance<typeof env.CAMPAIGNS.create>;
beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(env.WHATSAPP_SEND, "send").mockResolvedValue(undefined as never);
  vi.spyOn(env.WHATSAPP_EVENTS, "send").mockResolvedValue(undefined as never);
  batches = vi.spyOn(env.WHATSAPP_SEND, "sendBatch").mockResolvedValue(undefined as never);
  runs = vi.spyOn(env.CAMPAIGNS, "create").mockResolvedValue({} as never);
});

const jobs = () => batches.mock.calls.flatMap(([list]) => [...list].map((m) => m.body as WhatsAppSendJob));

async function deliver(list: WhatsAppSendJob[]) {
  const sent: any[] = [];
  const meta = (async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(await new Response(init.body).text()));
    return Response.json({ messages: [{ id: `wamid.${crypto.randomUUID()}` }] });
  }) as unknown as typeof fetch;
  const messages = list.map((body, i) => ({ id: `j${i}`, timestamp: new Date(), body, attempts: 1, ack: () => {}, retry: () => {} }));
  await handleWhatsAppSendBatch({ queue: "relay-whatsapp-send", messages } as never, env, meta);
  return sent;
}

let seq = 0;
async function setup(people = 3) {
  const n = ++seq;
  const workspaceId = `wsp_wa_camp_${n}`;
  const from = `+659300${String(n).padStart(4, "0")}`;
  await securityDb(env).insert(workspace).values({ id: workspaceId, name: workspaceId, slug: `wa-camp-${n}` });
  const [{ id: appId }] = await securityDb(env).insert(app).values({ workspaceId, name: "Web", slug: "web" }).returning({ id: app.id });
  const platform = { workspaceId, appId: null, keyId: null, userId: null, platformAdmin: true } as Principal;
  await addWhatsAppNumber(env, platform, { appId, wabaId: `89000${n}`, phoneNumberId: `pn-camp-${n}`, phone: from, accessToken: "EAAG-campaign" });
  await storeTemplates(`pn-camp-${n}`, offer, photo);
  const owner = { ...platform, platformAdmin: false, userId: "usr_1", grants: [{ whatsapp: ["read", "send", "manage"] }] } as unknown as Principal;
  const stranger = { ...owner, userId: "usr_2", grants: [{ whatsapp: ["read", "send"] }] } as unknown as Principal;
  const stub = clientFor(env, workspaceId);
  const segment = await stub.createSegment(workspaceId, appId, { name: "Regulars", consentSource: "express_optin" });
  const phone = (i: number) => `+6581${String(n).padStart(2, "0")}${String(i).padStart(4, "0")}`;
  await stub.importMembers(workspaceId, segment.id, Array.from({ length: people }, (_, i) => ({ phone: phone(i), firstName: i === 0 ? undefined : `P${i}`, whatsappConsentAt: Date.now() - DAY })) as never);
  const inDo = <T>(fn: (o: import("../src/do/client-do").ClientDO) => T) => runInDurableObject(stub, (o) => fn(o));
  const messages = () => inDo((o) => o["db"].select().from(schema.waMessage).all());
  const numberId = (await listNumbers(owner))[0].id;
  const input = (over: Partial<WhatsAppCampaignInput> = {}) =>
    whatsappCampaignSchema.parse({ numberId, name: "Sunday", template: { name: "sunday_offer", language: "en" }, variables: [{ from: "first_name", fallback: "there" }], segmentIds: [segment.id], ...over });
  const create = async (over: Partial<WhatsAppCampaignInput> = {}) => {
    const { id } = await createCampaign(env, owner, input(over));
    await stub.startWhatsAppCampaign(workspaceId, id, 1);
    return id;
  };
  const step = (id: string, limit: number | null = 1000, runSeq = 1) => stub.whatsappCampaignStep(workspaceId, id, runSeq, limit);
  return { workspaceId, appId, from, owner, stranger, stub, segment, phone, messages, input, create, step, inDo, numberId, phoneNumberId: `pn-camp-${n}` };
}

async function listNumbers(p: Principal) {
  const { visibleNumbers } = await import("../src/services/whatsapp-inbox");
  return visibleNumbers(env, p);
}

describe("WhatsApp campaigns", { timeout: 60_000 }, () => {
  it("sends a marketing template to each person once, with their first name", async () => {
    const t = await setup();
    const id = await t.create();
    expect(runs.mock.calls[0][0]).toMatchObject({ id: `${id}-1`, params: { channel: "whatsapp", campaignId: id, runSeq: 1 } });
    expect(await t.step(id)).toMatchObject({ state: "done" });
    const sent = await deliver(jobs());
    expect(sent.map((s) => s.template.components[0].parameters[0].text).sort()).toEqual(["P1", "P2", "there"]);
    expect(await getCampaign(env, t.owner, id)).toMatchObject({ status: "sent", segmentNames: ["Regulars"], counts: { people: 3, sent: 3, waiting: 0, failed: 0 } });
    expect(await t.step(id)).toMatchObject({ state: "stopped" });
    expect(await t.messages()).toHaveLength(3);
  });

  it("queues the same people again after a lost step, without a second message", async () => {
    const t = await setup();
    const id = await t.create();
    batches.mockRejectedValueOnce(new Error("queue down"));
    // Caught inside the object: an error that crosses out of it also counts as unhandled.
    const failed = await t.inDo((o) => o.whatsappCampaignStep(t.workspaceId, id, 1, 1000).then(() => null, (err: Error) => err.message));
    expect(failed).toBe("queue down");
    expect(await t.messages()).toHaveLength(3);
    await t.step(id);
    expect(await t.messages()).toHaveLength(3);
    expect(jobs().length).toBeGreaterThanOrEqual(3);
    expect(await deliver(jobs())).toHaveLength(3);
  });

  it("skips people who said STOP or never agreed to WhatsApp", async () => {
    const t = await setup();
    await t.stub.importMembers(t.workspaceId, t.segment.id, [{ phone: "+6588880000", firstName: "NoYes" }] as never);
    const { block } = await import("../src/do/whatsapp");
    await t.inDo((o) => block(o["db"], o["optoutKey"](), { phone: t.phone(1), bsuid: null }, "customer", Date.now()));
    expect(await previewWhatsAppAudience(env, t.owner, { numberId: t.numberId, segmentIds: [t.segment.id] })).toEqual({ members: 4, reachable: 2, optedOut: 1 });
    const id = await t.create();
    await t.step(id);
    expect((await deliver(jobs())).map((s) => s.to).sort()).toEqual([t.phone(0), t.phone(2)].sort());
  });

  it("waits at Meta's daily limit and carries on when it frees up", async () => {
    const t = await setup();
    const id = await t.create();
    expect(await t.step(id, 2)).toMatchObject({ state: "limit" });
    expect(await getCampaign(env, t.owner, id)).toMatchObject({ waiting: true, status: "sending", counts: { people: 2 } });
    await t.inDo((o) => o["ctx"].storage.sql.exec("UPDATE wa_message SET created_at = created_at - ?", DAY + 1));
    expect(await t.step(id, 2)).toMatchObject({ state: "done" });
    expect(await getCampaign(env, t.owner, id)).toMatchObject({ waiting: false, counts: { people: 3 } });
  });

  it("pauses, resumes as a new run, and stops the old one", async () => {
    const t = await setup();
    const id = await t.create();
    await pauseCampaign(env, t.owner, id);
    expect(await t.step(id)).toMatchObject({ state: "stopped" });
    await resumeCampaign(env, t.owner, id);
    expect(runs.mock.calls.at(-1)![0]).toMatchObject({ id: `${id}-2` });
    expect(await t.step(id)).toMatchObject({ state: "stopped" });
    expect(await t.step(id, 1000, 2)).toMatchObject({ state: "done" });
    await expect(pauseCampaign(env, t.owner, id)).rejects.toThrow("whatsapp_campaign_state");
  });

  it("does not send what was still waiting when it is cancelled", async () => {
    const t = await setup();
    const id = await t.create();
    await t.step(id, 2);
    await cancelCampaign(env, t.owner, id);
    expect(await deliver(jobs())).toHaveLength(0);
    expect(await getCampaign(env, t.owner, id)).toMatchObject({ status: "cancelled", counts: { failed: 2 }, failures: [{ error: "whatsapp_campaign_cancelled", people: 2 }] });
  });

  it("pauses with the reason when the number can no longer send", async () => {
    const t = await setup();
    const id = await t.create();
    expect(await t.step(id, null)).toMatchObject({ state: "stopped" });
    expect(await getCampaign(env, t.owner, id)).toMatchObject({ status: "paused", error: "whatsapp_number_not_found" });
  });

  it("keeps campaign chats out of the inbox until the customer answers", async () => {
    const t = await setup();
    const id = await t.create();
    await t.step(id);
    const quiet = () => t.inDo((o) => o["db"].select({ quiet: schema.waConversation.quiet }).from(schema.waConversation).all().map((r) => r.quiet));
    expect(await quiet()).toEqual([1, 1, 1]);
    const list = await t.stub.listWhatsApp(t.workspaceId, { numberIds: [t.numberId], tab: "open", userId: "usr_1" } as never);
    expect(list.rows).toHaveLength(0);
    await t.stub.applyWhatsAppEvents(t.workspaceId, (await findWhatsAppNumber(env, t.phoneNumberId))!, [
      { kind: "message", metaMessageId: `wamid.${id}`, at: Date.now(), phone: t.phone(1), bsuid: null, username: null, profileName: "P1", type: "text", preview: "Yes please", payload: JSON.stringify({ text: { body: "Yes please" } }) },
    ]);
    const after = await t.stub.listWhatsApp(t.workspaceId, { numberIds: [t.numberId], tab: "open", userId: "usr_1" } as never);
    expect(after.rows.map((r) => r.preview)).toEqual(["Yes please"]);
  });

  it("refuses marketing outside a campaign, and campaigns on numbers a person cannot see", async () => {
    const t = await setup();
    const key = { workspaceId: t.workspaceId, appId: t.appId, keyId: "key_1", userId: null } as KeyPrincipal;
    await expect(
      sendWhatsAppMessage(env, key, { from: t.from, to: t.phone(0), type: "template", template: { name: "sunday_offer", language: "en", variables: ["Mei"] } } as never),
    ).rejects.toThrow("whatsapp_template_marketing");
    await expect(createCampaign(env, t.stranger, t.input())).rejects.toThrow("not found");
    const id = await t.create();
    await expect(getCampaign(env, t.stranger, id)).rejects.toThrow("not found");
    expect((await listCampaigns(env, t.stranger)).campaigns).toHaveLength(0);
    expect((await listCampaigns(env, t.owner)).campaigns).toMatchObject([{ id, numberId: t.numberId }]);
  });

  it("lists email and WhatsApp campaigns together, newest first, across pages", async () => {
    const t = await setup(1);

    await t.create();
    for (let i = 0; i < 55; i++) await t.stub.createCampaign(t.workspaceId, t.appId, `Email ${i}`);
    await t.create();
    const seen: { id: string; channel: string; createdAt: number }[] = [];
    let cursor: string | undefined;
    do {
      const page = await listAllCampaigns(env, t.owner, { appId: t.appId, cursor });
      seen.push(...page.rows);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toHaveLength(57);
    expect(new Set(seen.map((c) => c.id)).size).toBe(57);
    expect(seen.map((c) => c.createdAt)).toEqual([...seen.map((c) => c.createdAt)].sort((a, b) => b - a));
    expect((await listAllCampaigns(env, t.owner, { appId: t.appId, channel: "whatsapp" })).rows.map((c) => c.channel)).toEqual(["whatsapp", "whatsapp"]);
    // Someone without the number still sees the email campaigns, and none of its WhatsApp ones.
    const others = await listAllCampaigns(env, t.stranger, { appId: t.appId });
    expect(others.rows.every((c) => c.channel === "email")).toBe(true);
  });

  it("uploads the header's file once and uses it for everyone", async () => {
    const t = await setup();
    const upload = vi.fn(async (_url: string, init: RequestInit) => {
      await new Response(init.body).arrayBuffer();
      return Response.json({ id: "9001" });
    });
    const request = new Request("https://relay.test/x", { method: "POST", body: new Uint8Array(8), headers: { "content-type": "image/png", "content-length": "8" } });
    const { mediaId } = await uploadCampaignFile(env, t.owner, t.numberId, request, upload as unknown as typeof fetch);
    expect(mediaId).toBe("9001");
    await expect(createCampaign(env, t.owner, t.input({ template: { name: "photo_offer", language: "en" } }))).rejects.toThrow("whatsapp_template_mismatch");
    const id = await t.create({ template: { name: "photo_offer", language: "en" }, mediaId });
    await t.step(id);
    const sent = await deliver(jobs());
    expect(sent).toHaveLength(3);
    for (const s of sent) expect(s.template.components[0].parameters[0]).toEqual({ type: "image", image: { id: "9001" } });
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it("removes the campaign when its run cannot start", async () => {
    const t = await setup();
    runs.mockRejectedValueOnce(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(createCampaign(env, t.owner, t.input())).rejects.toThrow("could not schedule");
    expect((await listCampaigns(env, t.owner)).campaigns).toHaveLength(0);
  });

  it("runs from start to end, and pauses when a step keeps failing", async () => {
    const t = await setup();
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ whatsapp_business_manager_messaging_limit: "TIER_250" }));
    const step = { do: (_n: string, _c: unknown, fn: () => Promise<unknown>) => fn(), sleep: vi.fn(async () => {}), sleepUntil: vi.fn(async () => {}) };
    const { id } = await createCampaign(env, t.owner, t.input({ at: Date.now() + DAY }));
    const params = { workspaceId: t.workspaceId, campaignId: id, runSeq: 1, at: Date.now() + DAY };
    expect(await runWhatsAppCampaign(env, params, step as unknown as CampaignStep)).toBe("done");
    expect(step.sleepUntil).toHaveBeenCalledTimes(1);

    const { id: broken } = await createCampaign(env, t.owner, t.input());
    const failing = { ...step, do: (n: string, c: unknown, fn: () => Promise<unknown>) => (n.startsWith("people") ? Promise.reject(new Error("no")) : step.do(n, c, fn)) };
    expect(await runWhatsAppCampaign(env, { ...params, campaignId: broken, at: 0 }, failing as unknown as CampaignStep)).toBe("stopped");
    expect(await getCampaign(env, t.owner, broken)).toMatchObject({ status: "paused", error: "run_failed" });
  });

  it("reads Meta's daily limit", async () => {
    const read = (value: unknown) =>
      readDailyLimit({ token: "x", phoneNumberId: "1" }, (async () => Response.json({ whatsapp_business_manager_messaging_limit: value })) as unknown as typeof fetch);
    expect(await read("TIER_250")).toBe(250);
    expect(await read("TIER_2K")).toBe(2000);
    expect(await read("TIER_100K")).toBe(100_000);
    expect(await read("TIER_UNLIMITED")).toBe(Infinity);
    expect(await read(undefined)).toBeNull();
  });
});
