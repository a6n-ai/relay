import { env, runInDurableObject } from "cloudflare:test";
import { beforeAll, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import type { WhatsAppSendJob } from "../src/core/jobs";
import { templateAccounts } from "../src/core/whatsapp/events";
import { securityDb } from "../src/db/security/client";
import { app, workspace } from "../src/db/security/schema";
import { clientFor } from "../src/do/client";
import * as schema from "../src/do/client-schema";
import { handleWhatsAppSendBatch } from "../src/jobs/whatsapp-send-consumer";
import type { KeyPrincipal, Principal } from "../src/services/principal";
import { uploadWhatsAppFile } from "../src/services/whatsapp-media";
import { sendWhatsAppMessage } from "../src/services/whatsapp-messages";
import { addWhatsAppNumber } from "../src/services/whatsapp-numbers";
import {
  createWhatsAppTemplate, deleteWhatsAppTemplate, listWhatsAppTemplates, refreshWhatsAppTemplates, syncWhatsAppTemplates, templateCreateSchema, uploadTemplateSample,
} from "../src/services/whatsapp-templates";
import { fillText, placeholders, templateNote, templateParts, templateProblem, type UtilityTemplateInput } from "../src/shared/whatsapp-template";
import { applyMigrations } from "./migrate";
import { orderShipped, storeTemplates } from "./whatsapp-template-fixture";

const CUSTOMER = "+6581234567";
const TOKEN = "EAAG-template-token";
const parts = (...c: object[]) => JSON.stringify(c);
const loginCode = { ...orderShipped, id: "7002", name: "login_code", category: "AUTHENTICATION", components: parts({ type: "BODY", text: "{{1}} is your verification code." }) };

beforeAll(applyMigrations, 120_000);

let enqueue: MockInstance<typeof env.WHATSAPP_SEND.send>;
let events: MockInstance<typeof env.WHATSAPP_EVENTS.send>;
beforeEach(() => {
  vi.restoreAllMocks();
  enqueue = vi.spyOn(env.WHATSAPP_SEND, "send").mockResolvedValue(undefined as never);
  events = vi.spyOn(env.WHATSAPP_EVENTS, "send").mockResolvedValue(undefined as never);
});

let seq = 0;
async function setup() {
  const n = ++seq;
  const workspaceId = `wsp_wa_tpl_${n}`;
  const from = `+659200${String(n).padStart(4, "0")}`;
  const wabaId = `88000${n}`;
  await securityDb(env).insert(workspace).values({ id: workspaceId, name: workspaceId, slug: `wa-tpl-${n}` });
  const [{ id: appId }] = await securityDb(env).insert(app).values({ workspaceId, name: "Web", slug: "web" }).returning({ id: app.id });
  const platform = { workspaceId, appId: null, keyId: null, userId: null, platformAdmin: true } as Principal;
  await addWhatsAppNumber(env, platform, { appId, wabaId, phoneNumberId: `pn-tpl-${n}`, phone: from, accessToken: TOKEN });
  const accountId = await storeTemplates(`pn-tpl-${n}`, orderShipped, loginCode);
  const owner = { ...platform, platformAdmin: false, userId: "usr_1", grants: [{ whatsapp: ["read", "send", "manage"] }] } as unknown as Principal;
  const member = { ...owner, grants: [{ whatsapp: ["read", "send"] }] } as unknown as Principal;
  const p = { workspaceId, appId, keyId: "key_1", userId: null } as KeyPrincipal;
  const stub = clientFor(env, workspaceId);
  const inDo = <T>(fn: (db: import("../src/do/client-do").ClientDO["db"]) => T) => runInDurableObject(stub, (o) => fn(o.db));
  const messages = () => inDo((db) => db.select().from(schema.waMessage).all());
  const send = (template: object, over: object = {}) => sendWhatsAppMessage(env, p, { from, to: CUSTOMER, type: "template", template: { language: "en", ...template }, ...over } as never);
  const store = (...list: (typeof orderShipped)[]) => storeTemplates(`pn-tpl-${n}`, ...list);
  return { workspaceId, wabaId, accountId, owner, member, p, stub, messages, send, store };
}

async function deliver(answer: () => Response = () => Response.json({ messages: [{ id: `wamid.${crypto.randomUUID()}` }] })) {
  const sent: any[] = [];
  const meta = (async (url: string, init: RequestInit) => {
    const body = await new Response(init.body).text();
    if (url.endsWith("/media")) return Response.json({ id: "9001" });
    sent.push(JSON.parse(body));
    return answer();
  }) as unknown as typeof fetch;
  const body = enqueue.mock.calls.at(-1)![0] as WhatsAppSendJob;
  await handleWhatsAppSendBatch({ queue: "relay-whatsapp-send", messages: [{ id: "j", timestamp: new Date(), body, attempts: 1, ack: () => {}, retry: () => {} }] } as never, env, meta);
  return sent;
}

describe("sending templates", { timeout: 60_000 }, () => {
  it("fills header, message and buttons, and keeps the text the customer reads", async () => {
    const t = await setup();
    await t.store({
      ...orderShipped, id: "7003", name: "order_full",
      components: parts(
        { type: "HEADER", format: "TEXT", text: "Order {{1}}" },
        { type: "BODY", text: "Hi {{1}}, it comes {{2}}." },
        { type: "FOOTER", text: "Demo Bakery" },
        { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Thanks" }, { type: "URL", text: "Track", url: "https://x.test/{{1}}" }] },
      ),
    });
    await t.send({ name: "order_full", variables: ["Mei", "today"], header: { text: "1042" }, buttons: ["abc"] });
    const [sent] = await deliver();
    expect(sent.template.components).toEqual([
      { type: "header", parameters: [{ type: "text", text: "1042" }] },
      { type: "body", parameters: [{ type: "text", text: "Mei" }, { type: "text", text: "today" }] },
      { type: "button", sub_type: "url", index: "1", parameters: [{ type: "text", text: "abc" }] },
    ]);
    const { conversationId } = (await t.messages())[0];
    expect((await t.stub.readWhatsApp(t.workspaceId, conversationId))!.items[0].text).toBe("Order 1042\n\nHi Mei, it comes today.\n\nDemo Bakery");
  });

  it("sends a file header through the same upload as a photo", async () => {
    const t = await setup();
    await t.store({ ...orderShipped, id: "7004", name: "with_photo", components: parts({ type: "HEADER", format: "IMAGE" }, { type: "BODY", text: "Ready!" }) });
    const file = new Request("https://relay.test/x", { method: "POST", headers: { "content-type": "image/png", "content-length": "3" }, body: "png" });
    const { mediaId } = await uploadWhatsAppFile(env, t.p, file);
    await expect(t.send({ name: "with_photo" })).rejects.toThrow("whatsapp_template_mismatch");
    await t.send({ name: "with_photo", header: { mediaId } });
    expect((await deliver())[0].template.components).toEqual([{ type: "header", parameters: [{ type: "image", image: { id: "9001" } }] }]);
  });

  it("refuses unknown, unapproved and marketing templates, and wrong values", async () => {
    const t = await setup();
    await t.store(
      { ...orderShipped, id: "7005", name: "paused", status: "PAUSED" },
      { ...orderShipped, id: "7006", name: "promo", category: "MARKETING" },
    );
    await expect(t.send({ name: "nope" })).rejects.toThrow("whatsapp_template_not_found");
    await expect(t.send({ name: "order_shipped", language: "ms", variables: ["1"] })).rejects.toThrow("whatsapp_template_not_found");
    await expect(t.send({ name: "paused", variables: ["1"] })).rejects.toThrow("whatsapp_template_not_approved");
    await expect(t.send({ name: "promo", variables: ["1"] })).rejects.toThrow("whatsapp_template_marketing");
    await expect(t.send({ name: "order_shipped" })).rejects.toThrow("whatsapp_template_mismatch");
    await expect(t.send({ name: "order_shipped", variables: ["a\nb"] })).rejects.toThrow("whatsapp_template_mismatch");
    expect(await t.messages()).toHaveLength(0);
  });

  it("stops a queued template that Meta moved to marketing meanwhile", async () => {
    const t = await setup();
    await t.send({ name: "order_shipped", variables: ["1"] });
    await t.store({ ...orderShipped, category: "MARKETING" });
    expect(await deliver()).toHaveLength(0);
    expect((await t.messages())[0]).toMatchObject({ status: "failed", error: "whatsapp_template_marketing" });
  });
});

describe("login codes", { timeout: 60_000 }, () => {
  it("sends the code twice, as Meta wants, and never keeps it", async () => {
    const t = await setup();
    await t.send({ name: "login_code", code: "SECRET-42" });
    const [queued] = await t.messages();
    expect(queued.codeEnc).toBeTruthy();
    expect(JSON.stringify(queued)).not.toContain("SECRET-42");
    const [sent] = await deliver();
    const parameters = [{ type: "text", text: "SECRET-42" }];
    expect(sent.template.components).toEqual([{ type: "body", parameters }, { type: "button", sub_type: "url", index: "0", parameters }]);
    expect((await t.messages())[0]).toMatchObject({ status: "sent", codeEnc: null, preview: "Login code ••••••" });
  });

  it("forgets the code after a refusal that quotes it, and offers no resend", async () => {
    const t = await setup();
    await t.send({ name: "login_code", code: "SECRET-42" });
    await deliver(() => Response.json({ error: { code: 132000, message: "bad value SECRET-42" } }, { status: 400 }));
    const [row] = await t.messages();
    expect(row).toMatchObject({ status: "failed", codeEnc: null, error: "Meta error 132000: bad value [code]" });
    expect((await t.stub.readWhatsApp(t.workspaceId, row.conversationId))!.items[0].repeatable).toBe(false);
  });

  it("goes before waiting messages, and to a customer who said STOP", async () => {
    const t = await setup();
    await t.send({ name: "order_shipped", variables: ["1042"] });
    const { conversationId } = (await t.messages())[0];
    await t.stub.setWhatsAppBlocked(t.workspaceId, conversationId, true);
    await t.send({ name: "login_code", code: "777" });
    const sent = await deliver();
    expect(sent.map((s) => s.template.name)).toEqual(["login_code"]);
    expect((await t.messages())[0]).toMatchObject({ status: "failed", error: "whatsapp_opted_out" });
    await t.stub.setWhatsAppBlocked(t.workspaceId, conversationId, false);
    await expect(t.send({ name: "order_shipped", variables: ["1"] })).resolves.toMatchObject({ status: "queued" });
  });

  it("needs a phone number, and the code field", async () => {
    const t = await setup();
    await expect(t.send({ name: "login_code", code: "1" }, { to: undefined, recipient: "SG.1" })).rejects.toThrow("whatsapp_code_needs_phone");
    await expect(t.send({ name: "login_code", variables: ["1"] })).rejects.toThrow("whatsapp_template_mismatch");
    await expect(t.send({ name: "order_shipped", variables: ["1"], code: "1" })).rejects.toThrow("whatsapp_template_mismatch");
  });
});

const metaTemplate = (over: object = {}) => ({ id: "1", name: "a", language: "en", category: "UTILITY", status: "APPROVED", rejected_reason: "NONE", components: [], ...over });
const answering = (...answers: (() => Response)[]) => {
  const calls: { url: string; init: RequestInit }[] = [];
  const impl = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    return (answers[calls.length - 1] ?? answers.at(-1)!)();
  }) as unknown as typeof fetch;
  return { impl, calls };
};

describe("the template list", { timeout: 60_000 }, () => {
  it("replaces the list with all pages of Meta's, and keeps it when Meta fails", async () => {
    const t = await setup();
    const meta = answering(
      () => Response.json({ data: [metaTemplate()], paging: { next: "https://x", cursors: { after: "c1" } } }),
      () => Response.json({ data: [metaTemplate({ id: "2", name: "b", status: "REJECTED", rejected_reason: "SCAM" })] }),
    );
    expect(await syncWhatsAppTemplates(env, t.wabaId, meta.impl)).toBe(true);
    expect(meta.calls[1].url).toContain("after=c1");
    const names = async () => (await listWhatsAppTemplates(env, t.owner)).templates.map((x) => [x.name, x.reason]);
    expect(await names()).toEqual([["a", null], ["b", "SCAM"]]);
    const down = answering(() => Response.json({ data: [metaTemplate()], paging: { next: "https://x", cursors: { after: "c1" } } }), () => new Response("", { status: 500 }));
    expect(await syncWhatsAppTemplates(env, t.wabaId, down.impl)).toBe(false);
    expect(await names()).toHaveLength(2);
  });

  it("a slow answer does not undo a template made meanwhile", async () => {
    const t = await setup();
    await t.stub.replaceWhatsAppTemplates(t.workspaceId, t.accountId, [], Date.now() - 60_000);
    expect((await listWhatsAppTemplates(env, t.owner)).templates).toHaveLength(2);
  });

  it("reads which accounts changed from Meta's webhook", () => {
    const change = (field: string) => ({ object: "whatsapp_business_account", entry: [{ id: "8800012", changes: [{ field, value: {} }] }] });
    expect(templateAccounts(change("message_template_status_update"))).toEqual(["8800012"]);
    expect(templateAccounts(change("template_category_update"))).toEqual(["8800012"]);
    expect(templateAccounts(change("messages"))).toEqual([]);
    expect(templateAccounts(null)).toEqual([]);
  });

  it("asks for the list when a number is added", async () => {
    const t = await setup();
    expect(events).toHaveBeenCalledWith({ kind: "templates", wabaId: t.wabaId });
  });
});

const utility: UtilityTemplateInput = { category: "UTILITY", header: null, body: "Order {{1}} is ready.", samples: ["1042"], buttons: [] };

describe("creating and deleting templates", { timeout: 60_000 }, () => {
  it("sends Meta its shape, stores the answer, and deletes only that one", async () => {
    const t = await setup();
    const made = answering(() => Response.json({ id: "555", status: "PENDING", category: "UTILITY" }));
    const input = templateCreateSchema.parse({
      ...utility, accountId: t.accountId, name: "ready", language: "en", footer: "Bye",
      header: { kind: "text", text: "Hi {{1}}", sample: "Mei" },
      buttons: [{ type: "URL", text: "Track", url: "https://x.test/{{1}}", sample: "abc" }, { type: "QUICK_REPLY", text: "Thanks" }],
    });
    await createWhatsAppTemplate(env, t.owner, input, made.impl);
    expect(JSON.parse(made.calls[0].init.body as string).components).toEqual([
      { type: "HEADER", format: "TEXT", text: "Hi {{1}}", example: { header_text: ["Mei"] } },
      { type: "BODY", text: "Order {{1}} is ready.", example: { body_text: [["1042"]] } },
      { type: "FOOTER", text: "Bye" },
      { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Thanks" }, { type: "URL", text: "Track", url: "https://x.test/{{1}}", example: ["abc"] }] },
    ]);
    const find = async () => (await listWhatsAppTemplates(env, t.owner)).templates.find((x) => x.id === "555");
    expect(await find()).toMatchObject({ name: "ready", status: "PENDING" });
    const gone = answering(() => Response.json({ success: true }));
    await deleteWhatsAppTemplate(env, t.owner, { accountId: t.accountId, id: "555" }, gone.impl);
    expect(gone.calls[0]).toMatchObject({ init: { method: "DELETE" } });
    expect(gone.calls[0].url).toContain("hsm_id=555&name=ready");
    expect(await find()).toBeUndefined();
  });

  it("builds a login code template", async () => {
    const t = await setup();
    const made = answering(() => Response.json({ id: "556", status: "APPROVED", category: "AUTHENTICATION" }));
    const base = { accountId: t.accountId, name: "code", language: "en", category: "AUTHENTICATION", securityLine: true, expiresInMinutes: 10 };
    await createWhatsAppTemplate(env, t.owner, templateCreateSchema.parse(base), made.impl);
    expect(JSON.parse(made.calls[0].init.body as string).components).toEqual([
      { type: "BODY", add_security_recommendation: true },
      { type: "FOOTER", code_expiration_minutes: 10 },
      { type: "BUTTONS", buttons: [{ type: "OTP", otp_type: "COPY_CODE" }] },
    ]);
  });

  it("creates marketing templates as marketing", async () => {
    const t = await setup();
    const made = answering(() => Response.json({ id: "557", status: "PENDING", category: "MARKETING" }));
    await createWhatsAppTemplate(env, t.owner, templateCreateSchema.parse({ ...utility, category: "MARKETING", accountId: t.accountId, name: "offer", language: "en" }), made.impl);
    expect(JSON.parse(made.calls[0].init.body as string).category).toBe("MARKETING");
  });

  it("shows Meta's own reason, without the token", async () => {
    const t = await setup();
    const no = answering(() => Response.json({ error: { code: 100, error_user_msg: `Name taken ${TOKEN}` } }, { status: 400 }));
    const input = templateCreateSchema.parse({ ...utility, accountId: t.accountId, name: "ready", language: "en" });
    await expect(createWhatsAppTemplate(env, t.owner, input, no.impl)).rejects.toThrow("Meta did not accept this template: Name taken [token]");
  });

  it("lets members read, but not change, and keeps workspaces apart", async () => {
    const [a, b] = [await setup(), await setup()];
    const input = templateCreateSchema.parse({ ...utility, accountId: a.accountId, name: "ready", language: "en" });
    const meta = answering(() => Response.json({ id: "1" }));
    await expect(createWhatsAppTemplate(env, a.member, input, meta.impl)).rejects.toThrow("forbidden");
    await expect(deleteWhatsAppTemplate(env, a.member, { accountId: a.accountId, id: "7001" }, meta.impl)).rejects.toThrow("forbidden");
    await expect(refreshWhatsAppTemplates(env, a.member, meta.impl)).rejects.toThrow("forbidden");
    await expect(createWhatsAppTemplate(env, b.owner, input, meta.impl)).rejects.toThrow("not found");
    // The member was given no number, so there is no account to list either.
    expect(await listWhatsAppTemplates(env, a.member)).toEqual({ accounts: [], templates: [] });
    expect(meta.calls).toHaveLength(0);
  });

  it("uploads a header sample to the token's own Meta app", async () => {
    const t = await setup();
    const meta = answering(() => Response.json({ id: "42" }), () => Response.json({ id: "upload:s1" }), () => Response.json({ h: "HANDLE" }));
    const file = (type: string) => new Request("https://relay.test/x", { method: "POST", headers: { "content-type": type, "content-length": "3" }, body: "png" });
    expect(await uploadTemplateSample(env, t.owner, t.accountId, file("image/png"), meta.impl)).toEqual({ handle: "HANDLE", kind: "image" });
    expect(meta.calls[1].url).toContain("/42/uploads?");
    expect(meta.calls[2].url).toMatch(/\/upload:s1$/);
    await expect(uploadTemplateSample(env, t.owner, t.accountId, file("text/plain"), meta.impl)).rejects.toThrow("whatsapp_file_type");
  });
});

describe("template rules", () => {
  it("finds and fills variables", () => {
    expect(placeholders("{{2}} and {{1}} and {{2}}")).toEqual(["1", "2"]);
    expect(placeholders("{{first_name}} {{day}}")).toEqual(["first_name", "day"]);
    expect(fillText("Hi {{1}}, {{2}}", ["1", "2"], ["Mei", ""])).toBe("Hi Mei, {{2}}");
    expect(templateParts("broken")).toMatchObject({ body: "", header: null, buttons: [] });
    expect(templateParts(parts({ type: "HEADER", format: "LOCATION" })).unsupported).toBe(true);
  });

  it("names the problem before Meta would", () => {
    expect(templateProblem(utility)).toBeNull();
    expect(templateProblem({ ...utility, body: "Order {{2}} is ready." })).toContain("Number the variables");
    expect(templateProblem({ ...utility, body: "Your order is {{1}}" })).toContain("cannot start or end");
    expect(templateProblem({ ...utility, samples: [] })).toContain("sample");
    expect(templateProblem({ ...utility, buttons: [{ type: "URL", text: "Go", url: "https://x.test/{{1}}/a", sample: "b" }] })).toContain("at its end");
    expect(templateNote({ status: "APPROVED", category: "UTILITY", reason: null })).toBeNull();
    expect(templateNote({ status: "REJECTED", category: "UTILITY", reason: "SCAM" })).toContain("scam");
  });
});
