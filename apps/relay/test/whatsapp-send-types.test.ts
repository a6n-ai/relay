import { env, runInDurableObject } from "cloudflare:test";
import { beforeAll, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import type { WhatsAppSendJob } from "../src/core/jobs";
import { previewOf } from "../src/core/whatsapp/content";
import { r2Keys } from "../src/core/r2-keys";
import { app, workspace } from "../src/db/security/schema";
import { securityDb } from "../src/db/security/client";
import { clientFor } from "../src/do/client";
import * as schema from "../src/do/client-schema";
import { expireUploads } from "../src/do/whatsapp-inbox";
import { handleWhatsAppSendBatch } from "../src/jobs/whatsapp-send-consumer";
import type { KeyPrincipal } from "../src/services/principal";
import { uploadWhatsAppFile, whatsappFileForApp } from "../src/services/whatsapp-media";
import { sendWhatsAppMessage } from "../src/services/whatsapp-messages";
import { addWhatsAppNumber, findWhatsAppNumber } from "../src/services/whatsapp-numbers";
import { fileProblem } from "../src/components/whatsapp/upload-file";
import { applyMigrations } from "./migrate";

const CUSTOMER = "+6581234567";
const DAY = 24 * 60 * 60 * 1000;

beforeAll(applyMigrations, 120_000);

let enqueue: MockInstance<typeof env.WHATSAPP_SEND.send>;
beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(env.WHATSAPP_EVENTS, "send").mockResolvedValue(undefined as never);
  enqueue = vi.spyOn(env.WHATSAPP_SEND, "send").mockResolvedValue(undefined as never);
});

let seq = 0;
// A customer who has just written, so every message type may be sent.
async function setup() {
  const n = ++seq;
  const workspaceId = `wsp_wa_types_${n}`;
  const from = `+659100${String(n).padStart(4, "0")}`;
  await securityDb(env).insert(workspace).values({ id: workspaceId, name: workspaceId, slug: `wa-types-${n}` });
  const apps = await securityDb(env)
    .insert(app)
    .values([{ workspaceId, name: "Web", slug: "web" }, { workspaceId, name: "Other", slug: "other" }])
    .returning({ id: app.id });
  const key = (appId: string) => ({ workspaceId, appId, keyId: "key_1", userId: null }) as KeyPrincipal;
  const admin = { workspaceId, appId: null, keyId: null, userId: null, platformAdmin: true };
  await addWhatsAppNumber(env, admin, { appId: apps[0].id, wabaId: `waba-t-${n}`, phoneNumberId: `pn-t-${n}`, phone: from, accessToken: "EAAG-types" });
  const number = (await findWhatsAppNumber(env, `pn-t-${n}`))!;
  const stub = clientFor(env, workspaceId);
  const metaId = `wamid.in${n}`;
  await stub.applyWhatsAppEvents(workspaceId, number, [
    {
      kind: "message", metaMessageId: metaId, at: Date.now(), phone: CUSTOMER, bsuid: null, username: null, profileName: "Mei",
      type: "text", preview: "Do you have cake?", payload: JSON.stringify({ text: { body: "Do you have cake?" } }),
    },
  ]);
  const p = key(apps[0].id);
  const inDo = <T>(fn: (db: import("../src/do/client-do").ClientDO["db"]) => T) => runInDurableObject(stub, (o) => fn(o.db));
  const messages = () => inDo((db) => db.select().from(schema.waMessage).all());
  const [incoming] = await messages();
  const send = (input: object, as = p) => sendWhatsAppMessage(env, as, { from, to: CUSTOMER, ...input } as never);
  const upload = (type: string, body = "file-bytes", query = "", as = p) =>
    uploadWhatsAppFile(env, as, new Request(`https://relay.test/x${query}`, { method: "POST", headers: { "content-type": type, "content-length": String(body.length) }, body }));
  const conversation = async () => (await stub.readWhatsApp(workspaceId, incoming.conversationId))!;
  return { workspaceId, stub, number, p, other: key(apps[1].id), send, upload, inDo, messages, metaId, incoming, conversation };
}

type Call = { url: string; body: string };
// A fake Meta: takes files and messages, and keeps what it was given.
function fakeMeta(over: { media?: () => Response; message?: () => Response } = {}) {
  const calls: Call[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: await new Response(init.body).text() });
    if (url.endsWith("/media")) return over.media?.() ?? Response.json({ id: "9001" });
    return over.message?.() ?? Response.json({ messages: [{ id: `wamid.out${calls.length}-${crypto.randomUUID()}` }] });
  }) as unknown as typeof fetch;
  return { impl, calls, sent: () => calls.filter((c) => c.url.endsWith("/messages")).map((c) => JSON.parse(c.body)) };
}

async function deliver(meta: typeof fetch) {
  const retry = vi.fn();
  const body = enqueue.mock.calls.at(-1)![0] as WhatsAppSendJob;
  await handleWhatsAppSendBatch({ queue: "relay-whatsapp-send", messages: [{ id: "job", timestamp: new Date(), body, attempts: 1, ack: () => {}, retry }] } as never, env, meta);
  return retry;
}

describe("sending files on WhatsApp", { timeout: 60_000 }, () => {
  it("gives Meta the file, then sends the message that shows it", async () => {
    const t = await setup();
    const { mediaId, type } = await t.upload("image/png; charset=x", "png-bytes");
    expect(type).toBe("image");
    const { messageId } = await t.send({ type: "image", image: { mediaId, caption: "Our cake" } });
    const meta = fakeMeta();
    await deliver(meta.impl);
    expect(meta.calls[0].url).toMatch(/\/media$/);
    expect(meta.calls[0].body).toContain("Content-Type: image/png\r\n\r\npng-bytes\r\n--");
    expect(meta.sent()[0]).toMatchObject({ type: "image", image: { id: "9001", caption: "Our cake" } });
    expect((await t.messages())[1]).toMatchObject({ status: "sent", preview: "Our cake" });
    const file = await whatsappFileForApp(env, t.p, messageId, new Request("https://relay.test/x"));
    expect(await file.text()).toBe("png-bytes");
    await expect(whatsappFileForApp(env, t.other, messageId, new Request("https://relay.test/x"))).rejects.toThrow("not found");
  });

  it("tries again when Meta does not take the file, and sends nothing meanwhile", async () => {
    const t = await setup();
    const { mediaId } = await t.upload("application/pdf", "pdf", "?filename=menu.pdf");
    await t.send({ type: "document", document: { mediaId } });
    const down = fakeMeta({ media: () => new Response("", { status: 500 }) });
    expect(await deliver(down.impl)).toHaveBeenCalled();
    expect(down.sent()).toHaveLength(0);
    expect((await t.messages())[1]).toMatchObject({ status: "queued" });
    await t.inDo((db) => void db.update(schema.waMessage).set({ notBefore: null }).run());
    const up = fakeMeta();
    await deliver(up.impl);
    expect(up.sent()[0].document).toEqual({ id: "9001", filename: "menu.pdf" });
  });

  it("refuses another app's upload, the wrong kind, and files WhatsApp does not take", async () => {
    const t = await setup();
    const foreign = await t.upload("image/png", "x", "", t.other);
    await expect(t.send({ type: "image", image: { mediaId: foreign.mediaId } })).rejects.toThrow("whatsapp_file_not_found");
    const pdf = await t.upload("application/pdf");
    await expect(t.send({ type: "image", image: { mediaId: pdf.mediaId } })).rejects.toThrow("whatsapp_file_not_found");
    await expect(t.upload("text/html")).rejects.toThrow("whatsapp_file_type");
    await expect(t.upload("image/webp", "x".repeat(500 * 1024 + 1))).rejects.toThrow("whatsapp_file_too_large");
    expect(await t.messages()).toHaveLength(1);
  });

  it("clears old uploads but keeps the files of sent messages", async () => {
    const t = await setup();
    const used = await t.upload("image/png");
    const unused = await t.upload("image/png");
    await t.send({ type: "image", image: { mediaId: used.mediaId } });
    expect(await t.inDo((db) => expireUploads(db, Date.now() + 6 * DAY, 100))).toEqual([]);
    expect(await t.inDo((db) => expireUploads(db, Date.now() + 8 * DAY, 100))).toEqual([r2Keys.whatsappMedia(t.workspaceId, unused.mediaId)]);
    await expect(t.send({ type: "image", image: { mediaId: used.mediaId } })).rejects.toThrow("whatsapp_file_not_found");
  });
});

describe("other WhatsApp message types", { timeout: 60_000 }, () => {
  it("sends places and contacts in Meta's shape, and shows them in the conversation", async () => {
    const t = await setup();
    await t.send({ type: "location", location: { latitude: 1.3, longitude: 103.8, name: "Bakery" } });
    await t.send({ type: "contacts", contacts: [{ name: "Tan Wei", phones: ["+6591112222"] }] });
    const meta = fakeMeta();
    await deliver(meta.impl);
    expect(meta.sent()[0].location).toEqual({ latitude: 1.3, longitude: 103.8, name: "Bakery" });
    expect(meta.sent()[1].contacts).toEqual([{ name: { formatted_name: "Tan Wei", first_name: "Tan Wei" }, phones: [{ phone: "+6591112222" }] }]);
    const items = (await t.conversation()).items;
    expect(items[1].text).toContain("Bakery\nhttps://www.google.com/maps?q=1.3,103.8");
    expect(items[2].text).toBe("Tan Wei\n+6591112222");
  });

  it("quotes and reacts to a message by Relay's ID", async () => {
    const t = await setup();
    await t.send({ type: "text", text: { body: "Yes" }, replyTo: t.incoming.id });
    await t.send({ type: "reaction", reaction: { messageId: t.incoming.id, emoji: "👍" } });
    const meta = fakeMeta();
    await deliver(meta.impl);
    expect(meta.sent()[0]).toMatchObject({ type: "text", context: { message_id: t.metaId } });
    expect(meta.sent()[1].reaction).toEqual({ message_id: t.metaId, emoji: "👍" });
    const items = (await t.conversation()).items;
    expect(items).toHaveLength(2);
    expect(items[0].reactions).toEqual(["👍"]);
    expect(items[1].quote).toEqual({ text: "Do you have cake?", fromUs: false });
  });

  it("refuses to quote a message of another conversation", async () => {
    const [a, b] = [await setup(), await setup()];
    await expect(a.send({ type: "text", text: { body: "Hi" }, replyTo: b.incoming.id })).rejects.toThrow("whatsapp_message_not_found");
  });
});

describe("sending again and read receipts", { timeout: 60_000 }, () => {
  // Async, so callers get a plain promise: a refused RPC promise handed to expect() is reported as unhandled.
  const reply = async (t: Awaited<ReturnType<typeof setup>>, content: object, idempotencyKey: string) =>
    t.stub.sendWhatsApp(t.workspaceId, {
      appId: t.p.appId, accountId: t.number.accountId, numberId: t.number.numberId, to: CUSTOMER, content: content as never, idempotencyKey, sentBy: "usr_1",
    });

  it("repeats a message with an unclear result, with its file, but never one that was sent", async () => {
    const t = await setup();
    const { mediaId } = await t.upload("image/png", "again-bytes");
    const first = await reply(t, { type: "image", mediaId }, "k1");
    await deliver(fakeMeta({ message: () => new Response("", { status: 500 }) }).impl);
    expect((await t.messages())[1].status).toBe("unknown");
    const second = await reply(t, { type: "again", messageId: first.messageId }, "k2");
    const meta = fakeMeta();
    await deliver(meta.impl);
    expect(meta.calls[0].body).toContain("again-bytes");
    expect(meta.sent()[0].image).toEqual({ id: "9001" });
    expect((await t.messages())[2]).toMatchObject({ id: second.messageId, type: "image", status: "sent" });
    await expect(reply(t, { type: "again", messageId: second.messageId }, "k3")).rejects.toThrow("whatsapp_message_not_found");
  });

  it("marks the customer's message as read when a person replies, not when an app does", async () => {
    const t = await setup();
    await t.send({ type: "text", text: { body: "Order update" } });
    const byApp = fakeMeta();
    await deliver(byApp.impl);
    expect(byApp.sent()).toHaveLength(1);
    await reply(t, { type: "text", body: "Yes, we do" }, "k1");
    const byPerson = fakeMeta();
    await deliver(byPerson.impl);
    expect(byPerson.sent()[1]).toEqual({ messaging_product: "whatsapp", status: "read", message_id: t.metaId });
  });
});

describe("messages the customer answers with a tap", { timeout: 60_000 }, () => {
  const cake = { id: "cake", title: "Cake" };

  it("sends buttons, a list, a link and a location request in Meta's shape", async () => {
    const t = await setup();
    await t.send({ type: "buttons", replyTo: t.incoming.id, buttons: { header: { text: "Today" }, body: "What would you like?", footer: "Open till 6", options: [cake, { id: "pie", title: "Pie" }] } });
    await t.send({ type: "list", list: { body: "Pick one", button: "See cakes", sections: [{ title: "Cakes", rows: [{ ...cake, description: "Chocolate" }] }] } });
    await t.send({ type: "link", link: { body: "Our menu", button: "Open menu", url: "https://example.com/menu" } });
    await t.send({ type: "location_request", location_request: { body: "Where are you?" } });
    const meta = fakeMeta();
    await deliver(meta.impl);
    const sent = meta.sent();
    expect(sent.map((m) => m.type)).toEqual(Array(4).fill("interactive"));
    expect(sent[0].context).toEqual({ message_id: t.metaId });
    expect(sent.map((m) => m.interactive)).toEqual([
      {
        type: "button",
        header: { type: "text", text: "Today" },
        body: { text: "What would you like?" },
        footer: { text: "Open till 6" },
        action: { buttons: [{ type: "reply", reply: cake }, { type: "reply", reply: { id: "pie", title: "Pie" } }] },
      },
      { type: "list", body: { text: "Pick one" }, action: { button: "See cakes", sections: [{ title: "Cakes", rows: [{ ...cake, description: "Chocolate" }] }] } },
      { type: "cta_url", body: { text: "Our menu" }, action: { name: "cta_url", parameters: { display_text: "Open menu", url: "https://example.com/menu" } } },
      { type: "location_request_message", body: { text: "Where are you?" }, action: { name: "send_location" } },
    ]);
    const items = (await t.conversation()).items.slice(1);
    expect(items.map((i) => i.text)).toEqual(["Today\n\nWhat would you like?\n\nOpen till 6", "Pick one", "Our menu\n\nhttps://example.com/menu", "Where are you?"]);
    expect(items.map((i) => i.choices)).toEqual([["Cake", "Pie"], ["Cake"], ["Open menu"], ["Send location"]]);
  });

  it("puts an uploaded file above the buttons, but only a photo, video or document", async () => {
    const t = await setup();
    const menu = await t.upload("application/pdf", "pdf", "?filename=menu.pdf");
    await t.send({ type: "buttons", buttons: { header: { mediaId: menu.mediaId }, body: "Our menu", options: [cake] } });
    const meta = fakeMeta();
    await deliver(meta.impl);
    expect(meta.sent()[0].interactive.header).toEqual({ type: "document", document: { id: "9001", filename: "menu.pdf" } });
    expect((await t.conversation()).items[1].media).toMatchObject({ kind: "document", name: "menu.pdf" });
    const sticker = await t.upload("image/webp");
    await expect(t.send({ type: "buttons", buttons: { header: { mediaId: sticker.mediaId }, body: "Hi", options: [cake] } })).rejects.toThrow("whatsapp_file_not_found");
  });

  it("refuses what Meta would refuse", async () => {
    const t = await setup();
    const buttons = (options: object[]) => t.send({ type: "buttons", buttons: { body: "Hi", options } });
    await expect(buttons([])).rejects.toThrow();
    await expect(buttons([1, 2, 3, 4].map((n) => ({ id: `${n}`, title: `${n}` })))).rejects.toThrow();
    await expect(buttons([cake, { id: "other", title: "Cake" }])).rejects.toThrow("its own text");
    const rows = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ id: `${from + i}`, title: "Row" }));
    const list = (...sections: object[][]) => t.send({ type: "list", list: { body: "Hi", button: "Open", sections: sections.map((r) => ({ title: "S", rows: r })) } });
    await expect(list(rows(0, 6), rows(6, 5))).rejects.toThrow("10 rows");
    await expect(list(rows(0, 2), rows(1, 1))).rejects.toThrow("its own id");
    await expect(t.send({ type: "link", link: { body: "Hi", button: "Open", url: "javascript:alert(1)" } })).rejects.toThrow("https://");
    expect(await t.messages()).toHaveLength(1);
  });

  it("shows a tap as the customer's words, and takes a tapped Stop as STOP", async () => {
    const t = await setup();
    const interactive = { type: "button_reply", button_reply: { id: "stop", title: "Stop" } };
    await t.stub.applyWhatsAppEvents(t.workspaceId, t.number, [
      {
        kind: "message", metaMessageId: "wamid.tap", at: Date.now() + 1000, phone: CUSTOMER, bsuid: null, username: null, profileName: "Mei",
        type: "interactive", preview: previewOf("interactive", { interactive }), payload: JSON.stringify({ interactive }),
      },
    ]);
    const c = await t.conversation();
    expect(c.items.at(-1)).toMatchObject({ kind: "in", text: "Stop", choices: [] });
    expect(c.blocked).toBe(true);
  });
});

describe("choosing a file", () => {
  it("says what is wrong before anything is uploaded", () => {
    expect(fileProblem({ name: "a.png", size: 10, type: "image/png" })).toBeNull();
    expect(fileProblem({ name: "a.png", size: 6 * 1024 * 1024, type: "image/png" })).toContain("up to 5 MB");
    expect(fileProblem({ name: "a.zip", size: 10, type: "application/zip" })).toContain("cannot send a.zip");
  });
});
