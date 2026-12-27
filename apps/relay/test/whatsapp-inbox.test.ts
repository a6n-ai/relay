import { env, runInDurableObject, SELF } from "cloudflare:test";
import { createContact, getContact, listContacts } from "../src/services/contacts";
import { and, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { requireActor } from "../src/console/actor";
import type { WhatsAppIncoming } from "../src/core/whatsapp/events";
import { securityDb } from "../src/db/security/client";
import { member, user } from "../src/db/security/schema";
import { clientFor } from "../src/do/client";
import * as schema from "../src/do/client-schema";
import { addApp } from "../src/services/apps";
import type { Principal } from "../src/services/principal";
import {
  addWhatsAppNote,
  assignWhatsApp,
  findWhatsAppPeople,
  getWhatsAppConversation,
  listWhatsAppConversations,
  markWhatsAppRead,
  replyWhatsApp,
  setWhatsAppBlocked,
  setWhatsAppStatus,
  startWhatsAppChat,
} from "../src/services/whatsapp-inbox";
import { addNumberGrant, addWhatsAppNumber, findWhatsAppNumber, removeNumberGrant } from "../src/services/whatsapp-numbers";
import { addMember, connectLive, cookieFor, createWorkspace, headersFor, openLive, ORIGIN, setActive } from "./console-helpers";
import { applyMigrations } from "./migrate";
import { orderShipped, storeTemplates } from "./whatsapp-template-fixture";

beforeAll(async () => {
  await applyMigrations();
  await SELF.fetch(`${ORIGIN}/sign-in`);
}, 120_000);

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(env.WHATSAPP_EVENTS, "send").mockResolvedValue(undefined as never);
  vi.spyOn(env.WHATSAPP_SEND, "send").mockResolvedValue(undefined as never);
});

const actorFor = (cookie: string) => requireActor(env, headersFor(cookie));
const HOUR = 60 * 60 * 1000;

let seq = 0;
async function setup() {
  const n = ++seq;
  const cookie = await cookieFor(`wai-admin-${n}@example.com`, "admin");
  const workspaceId = await createWorkspace(cookie, `wai-co-${n}`);
  await setActive(cookie, workspaceId);
  const admin = await actorFor(cookie);
  const { id: appId } = await addApp(env, admin, { name: "Web", slug: "web" });
  const number = async (k: string) => {
    const phoneNumberId = `pn-i-${n}-${k}`;
    await addWhatsAppNumber(env, admin, { appId, wabaId: `waba-i-${n}`, phoneNumberId, phone: `+65800${n}000${k}`, accessToken: "EAAG-inbox" });
    return (await findWhatsAppNumber(env, phoneNumberId))!;
  };
  const one = await number("1");
  let m = 0;
  const receive = (over: Partial<WhatsAppIncoming> = {}, at = one) =>
    clientFor(env, workspaceId).applyWhatsAppEvents(workspaceId, at, [
      {
        kind: "message", metaMessageId: `wamid.i${n}.${++m}`, at: Date.now(), phone: "+6591110000", bsuid: null, username: null,
        profileName: "Mei", type: "text", preview: "Where is my order?", payload: JSON.stringify({ text: { body: "Where is my order?" } }), ...over,
      },
    ]);
  const join = async (name: string, role: "member" | "billing" = "member") => {
    const email = `wai-${name}-${n}@example.com`;
    const actor = await actorFor(await addMember(workspaceId, email, role));
    const [row] = await securityDb(env).select({ id: member.id }).from(member).innerJoin(user, eq(user.id, member.userId))
      .where(and(eq(member.organizationId, workspaceId), eq(user.email, email)));
    return { actor, memberId: row.id };
  };
  const first = async (p: Principal = admin) => (await listWhatsAppConversations(env, p, { tab: "open" })).rows[0];
  return { workspaceId, cookie, admin, one, phoneNumberId: `pn-i-${n}-1`, number, receive, join, first };
}

describe("live updates", { timeout: 90_000 }, () => {
  it("tells the workspace's open pages about every change, but not what changed", async () => {
    const [t, elsewhere] = [await setup(), await setup()];
    const [page, stranger] = [await openLive("whatsapp", t.cookie), await openLive("whatsapp", elsewhere.cookie)];
    await t.receive();
    await page.next();
    const { id } = await t.first();
    const changes = [
      () => addWhatsAppNote(env, t.admin, id, "Call back"),
      () => setWhatsAppStatus(env, t.admin, id, "solved"),
      () => replyWhatsApp(env, t.admin, { conversationId: id, content: { type: "text" as const, body: "Hi" }, idempotencyKey: "k-live-1" }),
    ];
    for (const change of changes) {
      await change();
      await page.next();
    }
    expect(stranger.heard).toEqual([]);
    page.socket.send("ping");
    await vi.waitFor(() => expect(page.heard).toContain("pong"));
    for (const { socket } of [page, stranger]) socket.close();
  });

  it("opens only for people who may read WhatsApp, and only from Relay's own pages", async () => {
    const t = await setup();
    expect((await connectLive("whatsapp", "")).status).toBe(401);
    expect((await connectLive("whatsapp", await addMember(t.workspaceId, `wai-live-${seq}@example.com`, "billing"))).status).toBe(403);
    expect((await connectLive("whatsapp", t.cookie, { origin: "https://evil.example" })).status).toBe(403);
    expect((await connectLive("whatsapp", t.cookie, { upgrade: "" })).status).toBe(426);
  });
});

describe("WhatsApp inbox access", { timeout: 90_000 }, () => {
  it("shows members only their numbers, and stops at once when the grant goes", async () => {
    const t = await setup();
    const two = await t.number("2");
    await t.receive();
    await t.receive({ phone: "+6592220000", profileName: "Arun" }, two);
    const { id } = await t.first();
    const ravi = await t.join("ravi");
    const bill = await t.join("bill", "billing");
    expect((await listWhatsAppConversations(env, ravi.actor, { tab: "open" })).rows).toEqual([]);
    await expect(listWhatsAppConversations(env, bill.actor, { tab: "open" })).rejects.toThrow("forbidden");

    const grant = await addNumberGrant(env, t.admin, { numberId: two.numberId, memberId: ravi.memberId });
    const seen = await listWhatsAppConversations(env, ravi.actor, { tab: "open" });
    expect(seen.rows.map((r) => r.customer.name)).toEqual(["Arun"]);
    expect(seen.numbers.map((x) => x.id)).toEqual([two.numberId]);
    const other = (await listWhatsAppConversations(env, t.admin, { tab: "open", numberId: t.one.numberId })).rows[0].id;
    for (const act of [
      () => getWhatsAppConversation(env, ravi.actor, other),
      () => replyWhatsApp(env, ravi.actor, { conversationId: other, content: { type: "text" as const, body: "hi" }, idempotencyKey: "k-refused" }),
      () => addWhatsAppNote(env, ravi.actor, other, "note"),
      () => markWhatsAppRead(env, ravi.actor, other, Date.now()),
      () => setWhatsAppStatus(env, ravi.actor, other, "solved"),
      () => assignWhatsApp(env, ravi.actor, other, null),
      () => listWhatsAppConversations(env, ravi.actor, { tab: "open", numberId: t.one.numberId }),
    ]) await expect(act()).rejects.toThrow("not found");

    // Audience lists everyone, but a contact's chats follow the same rule.
    const contacts = (await listContacts(env, ravi.actor, {})).rows;
    const chatsOf = async (p: Principal, name: string) => (await getContact(env, p, contacts.find((c) => c.firstName === name)!.id)).chats;
    expect(contacts.map((c) => c.firstName).sort()).toEqual(["Arun", "Mei"]);
    expect(await chatsOf(ravi.actor, "Arun")).toMatchObject([{ numberId: two.numberId, phone: seen.numbers[0].phone, preview: "Where is my order?", status: "open" }]);
    expect(await chatsOf(ravi.actor, "Mei")).toEqual([]);
    expect(await chatsOf(t.admin, "Mei")).toHaveLength(1);

    await removeNumberGrant(env, t.admin, grant.id);
    await expect(getWhatsAppConversation(env, ravi.actor, seen.rows[0].id)).rejects.toThrow("not found");
    expect(id).toBeTruthy();
  });
});

describe("starting a WhatsApp chat", { timeout: 90_000 }, () => {
  const template = { type: "template" as const, name: "order_shipped", language: "en", variables: ["1042"] };
  const PHONE = "+6592220000";
  const person = { email: null, phone: null, firstName: null, lastName: null, section: null, tags: [] };
  const start = async () => {
    const t = await setup();
    await storeTemplates(t.phoneNumberId, orderShipped);
    const input = { numberId: t.one.numberId, to: PHONE, content: template, idempotencyKey: "new-chat-1" };
    return { ...t, input };
  };

  it("opens the chat for the person who started it, once", async () => {
    const t = await start();
    const chat = await startWhatsAppChat(env, t.admin, t.input);
    expect(await startWhatsAppChat(env, t.admin, t.input)).toEqual(chat);
    const c = await getWhatsAppConversation(env, t.admin, chat.conversationId);
    expect(c).toMatchObject({ status: "open", customer: { phone: PHONE }, assignee: { id: t.admin.userId }, replyUntil: null });
    expect(c.items).toHaveLength(1);
    expect(c.items[0]).toMatchObject({ text: "Order 1042 is on its way.", by: { id: t.admin.userId } });
    expect((await listWhatsAppConversations(env, t.admin, { tab: "mine" })).rows.map((r) => r.id)).toEqual([chat.conversationId]);
  });

  it("continues a chat that exists, and reopens it", async () => {
    const t = await start();
    await t.receive({ phone: PHONE });
    const { id } = await t.first();
    await setWhatsAppStatus(env, t.admin, id, "solved");
    expect(await startWhatsAppChat(env, t.admin, t.input)).toEqual({ conversationId: id });
    expect((await t.first()).id).toBe(id);
  });

  it("refuses someone who asked for no more messages, and leaves no chat behind", async () => {
    const t = await start();
    await createContact(env, t.admin, { ...person, phone: PHONE, firstName: "Ada", lastName: "Tan" });
    await createContact(env, t.admin, { ...person, email: "no-phone@example.com" });
    expect(await findWhatsAppPeople(env, t.admin, "ada")).toMatchObject([{ name: "Ada Tan", phone: PHONE, stopped: false }]);
    const { conversationId } = await startWhatsAppChat(env, t.admin, t.input);
    await setWhatsAppBlocked(env, t.admin, conversationId, true);
    expect(await findWhatsAppPeople(env, t.admin, "+65 9222")).toMatchObject([{ phone: PHONE, stopped: true }]);
    expect(await findWhatsAppPeople(env, t.admin, "")).toHaveLength(1);
    await expect(startWhatsAppChat(env, t.admin, { ...t.input, idempotencyKey: "new-chat-2" })).rejects.toMatchObject({ code: "whatsapp_opted_out" });
    // The same person, from another number of the same workspace.
    const two = await t.number("2");
    await expect(startWhatsAppChat(env, t.admin, { ...t.input, numberId: two.numberId, idempotencyKey: "new-chat-3" })).rejects.toMatchObject({ code: "whatsapp_opted_out" });
    expect((await listWhatsAppConversations(env, t.admin, { tab: "open" })).rows).toHaveLength(1);
  });

  it("needs a number shared with the person, for the chat and for the contacts", async () => {
    const t = await start();
    await createContact(env, t.admin, { ...person, phone: PHONE });
    const { actor, memberId } = await t.join("starter");
    expect(await findWhatsAppPeople(env, actor, "")).toEqual([]);
    await expect(startWhatsAppChat(env, actor, t.input)).rejects.toThrow("not found");
    await addNumberGrant(env, t.admin, { numberId: t.one.numberId, memberId });
    expect(await findWhatsAppPeople(env, actor, "")).toHaveLength(1);
    await expect(startWhatsAppChat(env, actor, t.input)).resolves.toHaveProperty("conversationId");
    const billing = await t.join("payer", "billing");
    await expect(findWhatsAppPeople(env, billing.actor, "")).rejects.toMatchObject({ code: "forbidden" });
    await expect(startWhatsAppChat(env, billing.actor, t.input)).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("WhatsApp conversations", { timeout: 90_000 }, () => {
  it("replies as a person, in the customer's conversation", async () => {
    const t = await setup();
    await t.receive();
    const row = await t.first();
    expect(row).toMatchObject({ lastFromUs: false, lastStatus: null });
    const input = { conversationId: row.id, content: { type: "text" as const, body: "On its way!" }, idempotencyKey: "reply-1" };
    await replyWhatsApp(env, t.admin, input);
    await replyWhatsApp(env, t.admin, input);
    const c = await getWhatsAppConversation(env, t.admin, row.id);
    expect(c.items.map((i) => [i.kind, i.text])).toEqual([["in", "Where is my order?"], ["out", "On its way!"]]);
    expect(c.items[1]).toMatchObject({ status: "queued", by: { id: t.admin.userId } });
    expect(await t.first()).toMatchObject({ preview: "On its way!", lastFromUs: true, lastStatus: "queued" });
    expect(c.replyUntil).toBeGreaterThan(Date.now() + 23 * HOUR);
  });

  it("shows the whole text, not the preview", async () => {
    const t = await setup();
    const body = "long ".repeat(200).trim();
    await t.receive({ preview: body.slice(0, 200), payload: JSON.stringify({ text: { body } }) });
    const c = await getWhatsAppConversation(env, t.admin, (await t.first()).id);
    expect(c.items[0].text).toBe(body);
  });

  it("refuses a reply after 24 hours and says until when one was possible", async () => {
    const t = await setup();
    await t.receive({ at: Date.now() - 25 * HOUR });
    const row = await t.first();
    await expect(replyWhatsApp(env, t.admin, { conversationId: row.id, content: { type: "text" as const, body: "hi" }, idempotencyKey: "late-reply" })).rejects.toThrow("whatsapp_window_closed");
    expect((await getWhatsAppConversation(env, t.admin, row.id)).replyUntil).toBeLessThan(Date.now());
  });

  it("counts unread per person, including a message that arrives late", async () => {
    const t = await setup();
    await t.receive();
    const row = await t.first();
    const ravi = await t.join("ravi");
    await addNumberGrant(env, t.admin, { numberId: t.one.numberId, memberId: ravi.memberId });
    await markWhatsAppRead(env, t.admin, row.id, Date.now());
    expect([(await t.first()).unread, (await t.first(ravi.actor)).unread]).toEqual([0, 1]);
    await new Promise((r) => setTimeout(r, 5));
    await t.receive({ at: Date.now() - 2 * HOUR });
    expect((await t.first()).unread).toBe(1);
    const list = (tab: "open" | "unread" | "mine", who = t.admin) => listWhatsAppConversations(env, who, { tab });
    expect((await list("unread")).rows.map((r) => r.id)).toEqual([row.id]);
    expect((await list("open")).counts).toEqual({ unread: 1, mine: 0 });
    await markWhatsAppRead(env, t.admin, row.id, Date.now());
    expect(await list("unread")).toMatchObject({ rows: [], counts: { unread: 0, mine: 0 } });
    expect((await list("open", ravi.actor)).counts.unread).toBe(1);
    await markWhatsAppRead(env, t.admin, row.id, Date.now());
    await markWhatsAppRead(env, t.admin, row.id, null);
    expect((await t.first()).unread).toBe(1);
  });

  it("leaves a message unread that arrived after the screen was loaded", async () => {
    const t = await setup();
    await t.receive();
    const row = await t.first();
    const seen = await getWhatsAppConversation(env, t.admin, row.id);
    await new Promise((r) => setTimeout(r, 5));
    await t.receive();
    await markWhatsAppRead(env, t.admin, row.id, seen.readTo);
    expect((await t.first()).unread).toBe(1);
    await markWhatsAppRead(env, t.admin, row.id, (await getWhatsAppConversation(env, t.admin, row.id)).readTo);
    expect((await t.first()).unread).toBe(0);
  });

  it("solves, and reopens with the same person when the customer writes", async () => {
    const t = await setup();
    await t.receive();
    const row = await t.first();
    await assignWhatsApp(env, t.admin, row.id, t.admin.userId);
    expect((await listWhatsAppConversations(env, t.admin, { tab: "mine" })).rows).toHaveLength(1);
    await setWhatsAppStatus(env, t.admin, row.id, "solved");
    expect(await t.first()).toBeUndefined();
    expect((await listWhatsAppConversations(env, t.admin, { tab: "solved" })).rows).toHaveLength(1);
    await t.receive();
    expect(await t.first()).toMatchObject({ id: row.id, assignee: { id: t.admin.userId } });
  });

  it("assigns only people who can see the number, and forgets them when they cannot", async () => {
    const t = await setup();
    await t.receive();
    const row = await t.first();
    const ravi = await t.join("ravi");
    await expect(assignWhatsApp(env, t.admin, row.id, ravi.actor.userId)).rejects.toThrow("whatsapp_assignee_no_access");
    const grant = await addNumberGrant(env, t.admin, { numberId: t.one.numberId, memberId: ravi.memberId });
    await assignWhatsApp(env, t.admin, row.id, ravi.actor.userId);
    const open = await getWhatsAppConversation(env, t.admin, row.id);
    expect(open.assignee?.id).toBe(ravi.actor.userId);
    expect(open.people.map((p) => p.id).sort()).toEqual([t.admin.userId, ravi.actor.userId].sort());
    await removeNumberGrant(env, t.admin, grant.id);
    expect((await getWhatsAppConversation(env, t.admin, row.id)).assignee).toBeNull();
    expect((await t.first()).assignee).toBeNull();
  });

  it("keeps notes private and in order with the messages", async () => {
    const t = await setup();
    await t.receive({ at: Date.now() - 1000 });
    const row = await t.first();
    vi.mocked(env.WHATSAPP_SEND.send).mockClear();
    await addWhatsAppNote(env, t.admin, row.id, "Call after 5");
    expect(env.WHATSAPP_SEND.send).not.toHaveBeenCalled();
    const c = await getWhatsAppConversation(env, t.admin, row.id);
    expect(c.items.map((i) => i.kind)).toEqual(["in", "note"]);
    expect((await t.first()).preview).toBe("Where is my order?");
  });

  it("keeps notes, assignment and unread when two contacts turn out to be one", async () => {
    const t = await setup();
    await t.receive({ phone: "+6593330000" });
    const byPhone = await t.first();
    await addWhatsAppNote(env, t.admin, byPhone.id, "VIP");
    await assignWhatsApp(env, t.admin, byPhone.id, t.admin.userId);
    await markWhatsAppRead(env, t.admin, byPhone.id, Date.now());
    await t.receive({ phone: null, bsuid: "SG.77" });
    await t.receive({ phone: "+6593330000", bsuid: "SG.77" });
    const { rows } = await listWhatsAppConversations(env, t.admin, { tab: "open" });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ unread: 3, assignee: { id: t.admin.userId } });
    const c = await getWhatsAppConversation(env, t.admin, rows[0].id);
    expect(c.items.filter((i) => i.kind === "note").map((i) => i.text)).toEqual(["VIP"]);
    expect(c.items.filter((i) => i.kind === "in")).toHaveLength(3);
    const left = await runInDurableObject(clientFor(env, t.workspaceId), (o) => o.db.select().from(schema.waRead).all());
    expect(left.every((r) => r.conversationId === rows[0].id)).toBe(true);
  });

  it("pages through conversations without repeats, even at the same time", async () => {
    const t = await setup();
    const at = Date.now() - HOUR;
    for (let i = 0; i < 45; i++) await t.receive({ at, phone: `+65944400${String(i).padStart(2, "0")}` });
    const one = await listWhatsAppConversations(env, t.admin, { tab: "open" });
    const two = await listWhatsAppConversations(env, t.admin, { tab: "open", cursor: one.nextCursor! });
    expect(new Set([...one.rows, ...two.rows].map((r) => r.id)).size).toBe(45);
    expect(two.nextCursor).toBeNull();
  });
});
