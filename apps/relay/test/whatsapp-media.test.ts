import { env, SELF } from "cloudflare:test";
import { beforeAll, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { requireActor } from "../src/console/actor";
import type { WhatsAppMediaJob } from "../src/core/jobs";
import { mediaOf, previewOf, textOf } from "../src/core/whatsapp/content";
import { downloadMedia } from "../src/core/whatsapp/media";
import { clientFor } from "../src/do/client";
import { addApp } from "../src/services/apps";
import { getWhatsAppConversation, listWhatsAppConversations } from "../src/services/whatsapp-inbox";
import { storeWhatsAppMedia, whatsappFile } from "../src/services/whatsapp-media";
import { addWhatsAppNumber, findWhatsAppNumber } from "../src/services/whatsapp-numbers";
import { addMember, cookieFor, createWorkspace, headersFor, ORIGIN, setActive } from "./console-helpers";
import { applyMigrations } from "./migrate";

const LINK = "https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1";
const CFG = { token: "EAAG-media", phoneNumberId: "pn" };
const BYTES = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);

const file = (body: BodyInit = BYTES, init: ResponseInit = {}) => new Response(body, { ...init, headers: { "content-length": "8", ...init.headers } });
// Meta: first the lookup, then the file.
const meta = (lookup: () => Response, download: () => Response = () => file()) => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return calls.length === 1 ? lookup() : download();
  }) as unknown as typeof fetch;
  return { impl, calls };
};
const found = () => Response.json({ url: LINK });

describe("message content", () => {
  it("names messages that have no words", () => {
    const say = (type: string, part: object) => previewOf(type, { [type]: part });
    expect(say("image", {})).toBe("Photo");
    expect(say("image", { caption: "My order" })).toBe("My order");
    expect(say("audio", { voice: true })).toBe("Voice message");
    expect(say("document", { filename: "bill.pdf" })).toBe("bill.pdf");
    expect(say("reaction", { emoji: "👍" })).toBe("Reacted 👍");
    expect(say("reaction", {})).toBe("Removed a reaction");
    expect(previewOf("contacts", { contacts: [{ name: { formatted_name: "Mei" } }] })).toBe("Contact: Mei");
  });

  it("writes out places and contact cards", () => {
    expect(textOf("location", "x", JSON.stringify({ location: { name: "Shop", latitude: 1.28, longitude: 103.8 } }))).toBe("Shop\nhttps://www.google.com/maps?q=1.28,103.8");
    expect(textOf("contacts", "x", JSON.stringify({ contacts: [{ name: { formatted_name: "Mei" }, phones: [{ phone: "+65 1" }] }] }))).toBe("Mei\n+65 1");
    expect(textOf("location", "Location", "not json")).toBe("Location");
  });

  it("refuses a media ID that could change the address it is put in", () => {
    expect(mediaOf("image", JSON.stringify({ image: { id: "123", mime_type: "image/jpeg" } }))).toMatchObject({ metaMediaId: "123" });
    expect(mediaOf("image", JSON.stringify({ image: { id: "1/../me?x=" } }))).toBeNull();
    expect(mediaOf("text", JSON.stringify({ text: { body: "hi" } }))).toBeNull();
  });
});

describe("downloading from Meta", () => {
  it("never sends the token to another host, and never follows a redirect", async () => {
    for (const url of ["https://evil.example/x", "http://lookaside.fbsbx.com/x", "https://fbsbx.com.evil.example/x", "nonsense"]) {
      const m = meta(() => Response.json({ url }));
      expect(await downloadMedia(CFG, "1", m.impl)).toMatchObject({ kind: "retry" });
      expect(m.calls).toHaveLength(1);
    }
    const m = meta(found, () => new Response(null, { status: 302, headers: { location: "https://evil.example" } }));
    expect(await downloadMedia(CFG, "1", m.impl)).toMatchObject({ kind: "retry" });
    expect(m.calls[1].init?.redirect).toBe("manual");
  });

  it("gives up only on a file Meta no longer has", async () => {
    const kind = async (status: number) => (await downloadMedia(CFG, "1", meta(() => Response.json({}, { status })).impl)).kind;
    expect([await kind(404), await kind(400), await kind(401), await kind(500)]).toEqual(["gone", "gone", "retry", "retry"]);
    const huge = meta(found, () => file(BYTES, { headers: { "content-length": String(200 * 1024 * 1024) } }));
    expect((await downloadMedia(CFG, "1", huge.impl)).kind).toBe("gone");
  });
});

let events: MockInstance<typeof env.WHATSAPP_EVENTS.send>;
beforeEach(() => {
  vi.restoreAllMocks();
  events = vi.spyOn(env.WHATSAPP_EVENTS, "send").mockResolvedValue(undefined as never);
});

let seq = 0;
async function setup() {
  const n = ++seq;
  const cookie = await cookieFor(`wam-${n}@example.com`, "admin");
  const workspaceId = await createWorkspace(cookie, `wam-co-${n}`);
  await setActive(cookie, workspaceId);
  const admin = await requireActor(env, headersFor(cookie));
  const { id: appId } = await addApp(env, admin, { name: "Web", slug: "web" });
  await addWhatsAppNumber(env, admin, { appId, wabaId: `waba-m-${n}`, phoneNumberId: `pn-m-${n}`, phone: `+6585000${n}`, accessToken: "EAAG-media" });
  const number = (await findWhatsAppNumber(env, `pn-m-${n}`))!;
  let m = 0;
  const receive = async (type: string, part: object, id = `wamid.m${n}.${++m}`) => {
    const raw = { [type]: part };
    await clientFor(env, workspaceId).applyWhatsAppEvents(workspaceId, number, [
      { kind: "message", metaMessageId: id, at: Date.now() - 1000 + m, phone: "+6591110000", bsuid: null, username: null, profileName: "Mei", type, preview: previewOf(type, raw), payload: JSON.stringify(raw) },
    ]);
    return id;
  };
  const items = async () => (await getWhatsAppConversation(env, admin, (await listWhatsAppConversations(env, admin, { tab: "open" })).rows[0].id)).items;
  const job = () => events.mock.calls.at(-1)![0] as WhatsAppMediaJob;
  const get = (messageId: string, headers: HeadersInit = {}, p = admin) => whatsappFile(env, p, messageId, new Request("http://localhost/x", { headers }));
  return { workspaceId, admin, receive, items, job, get };
}

describe("WhatsApp files", { timeout: 90_000 }, () => {
  beforeAll(async () => {
    await applyMigrations();
    await SELF.fetch(`${ORIGIN}/sign-in`);
  }, 120_000);

  it("stores a customer's photo and shows it only to people with access", async () => {
    const t = await setup();
    await t.receive("image", { id: "11", mime_type: "image/jpeg", caption: "My order" });
    expect((await t.items())[0]).toMatchObject({ text: "My order", media: { status: "pending", kind: "image" } });
    expect(await storeWhatsAppMedia(env, t.job(), false, meta(found).impl)).toBe(true);
    const [item] = await t.items();
    expect(item.media).toMatchObject({ status: "ready", inline: true, size: 8 });

    const res = await t.get(item.id);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(BYTES);
    const outsider = await requireActor(env, headersFor(await addMember(t.workspaceId, `wam-out-${seq}@example.com`, "member")));
    await expect(t.get(item.id, {}, outsider)).rejects.toThrow("not found");
    const biller = await requireActor(env, headersFor(await addMember(t.workspaceId, `wam-bill-${seq}@example.com`, "billing")));
    await expect(t.get(item.id, {}, biller)).rejects.toThrow("forbidden");
  });

  it("answers byte ranges, so voice notes play in Safari", async () => {
    const t = await setup();
    await t.receive("audio", { id: "12", mime_type: "audio/ogg; codecs=opus", voice: true });
    await storeWhatsAppMedia(env, t.job(), false, meta(found).impl);
    const [{ id }] = await t.items();
    const part = await t.get(id, { range: "bytes=2-4" });
    expect([part.status, part.headers.get("content-range"), part.headers.get("content-type")]).toEqual([206, "bytes 2-4/8", "audio/ogg"]);
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(BYTES.slice(2, 5));
    const whole = await t.get(id, { range: "bytes=0-" });
    expect((await whole.arrayBuffer()).byteLength).toBe(8);
  });

  it("only downloads a file that could run in the page", async () => {
    const t = await setup();
    await t.receive("document", { id: "13", mime_type: "text/html", filename: "../bill.html" });
    await storeWhatsAppMedia(env, t.job(), false, meta(found).impl);
    const [item] = await t.items();
    expect(item.media?.inline).toBe(false);
    const res = await t.get(item.id);
    expect(res.headers.get("content-type")).toBe("application/octet-stream");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment/);
    expect(res.headers.get("content-disposition")).not.toContain("..");
    await res.body?.cancel();
  });

  it("retries, then says the file is unavailable", async () => {
    const t = await setup();
    await t.receive("video", { id: "14", mime_type: "video/mp4" });
    const down = () => meta(() => Response.json({}, { status: 500 })).impl;
    expect(await storeWhatsAppMedia(env, t.job(), false, down())).toBe(false);
    expect((await t.items())[0].media?.status).toBe("pending");
    expect(await storeWhatsAppMedia(env, t.job(), true, down())).toBe(true);
    const [item] = await t.items();
    expect(item.media?.status).toBe("failed");
    await expect(t.get(item.id)).rejects.toThrow("not found");
  });

  it("asks for the file again when Meta repeats an event whose file is still missing", async () => {
    const t = await setup();
    const id = await t.receive("image", { id: "15", mime_type: "image/png" });
    events.mockClear();
    await t.receive("image", { id: "15", mime_type: "image/png" }, id);
    expect(events).toHaveBeenCalledTimes(1);
    await storeWhatsAppMedia(env, t.job(), false, meta(found).impl);
    events.mockClear();
    await t.receive("image", { id: "15", mime_type: "image/png" }, id);
    expect(events).not.toHaveBeenCalled();
  });

  it("puts a reaction on its message, newest only, and removes it", async () => {
    const t = await setup();
    const id = await t.receive("text", { body: "Hello" });
    await t.receive("reaction", { message_id: id, emoji: "👍" });
    await t.receive("reaction", { message_id: id, emoji: "❤️" });
    expect((await t.items()).map((i) => [i.text, i.reactions])).toEqual([["Hello", ["❤️"]]]);
    await t.receive("reaction", { message_id: id });
    expect((await t.items()).map((i) => [i.text, i.reactions])).toEqual([["Hello", []]]);
  });
});
