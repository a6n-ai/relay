import { env, runInDurableObject, SELF } from "cloudflare:test";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { requireActor } from "../src/console/actor";
import { createAddress, createAddressGrant } from "../src/core/addresses";
import type { InboundJob } from "../src/core/jobs";
import { coreDb } from "../src/db/core/client";
import { sendingDomain } from "../src/db/core/schema";
import { securityDb } from "../src/db/security/client";
import { app, member, user } from "../src/db/security/schema";
import { clientFor } from "../src/do/client";
import { deleteHistoryRows } from "../src/do/domain-cleanup";
import { summaryDrift } from "../src/do/thread-summary";
import { composeBoxes, composeMessage, getThread, listThreads, markThreadRead, replyToThread } from "../src/services/mail";
import * as schema from "../src/do/client-schema";
import { addMember, connectLive, cookieFor, createWorkspace, headersFor, openLive, ORIGIN, setActive } from "./console-helpers";
import { applyMigrations } from "./migrate";

beforeAll(async () => {
  await applyMigrations();
});

beforeEach(() => {
  vi.spyOn(env.SEND, "send").mockResolvedValue(undefined as never);
});
afterEach(() => vi.restoreAllMocks());

const db = securityDb(env);

async function tenant(slug: string, kind: "both" | "inbox" = "both") {
  const cookie = await cookieFor(`${slug}-owner@example.com`, "user");
  const workspaceId = await createWorkspace(cookie, slug);
  await setActive(cookie, workspaceId);
  const [a] = await db.insert(app).values({ workspaceId, name: "App A", slug: "a" }).returning();
  await coreDb(env).insert(sendingDomain).values({ workspaceId, domain: `${slug}.test`, sesRegion: "ap-south-1", status: "verified" });
  const { id: addressId } = await createAddress(env, { workspaceId, appId: a.id, email: `support@${slug}.test`, kind, canSend: kind !== "inbox" });
  const owner = await requireActor(env, headersFor(cookie));
  return { workspaceId, appId: a.id, addressId, owner, slug, cookie };
}

type T = Awaited<ReturnType<typeof tenant>>;

const eml = (o: { from: string; to: string; subject: string; messageId: string; inReplyTo?: string; text: string }) =>
  new TextEncoder().encode(
    [
      `Authentication-Results: mx; dmarc=pass header.from=${o.from.slice(o.from.indexOf("@") + 1)}`,
      `From: ${o.from}`,
      `To: ${o.to}`,
      `Subject: ${o.subject}`,
      `Message-ID: <${o.messageId}>`,
      ...(o.inReplyTo ? [`In-Reply-To: <${o.inReplyTo}>`] : []),
      "Date: Tue, 01 Jul 2025 10:00:00 +0000",
      "Content-Type: text/plain; charset=utf-8",
      "",
      o.text,
    ].join("\r\n"),
  ).buffer as ArrayBuffer;

async function arrive(t: T, o: { from?: string; subject: string; messageId: string; inReplyTo?: string; text: string; at: number; addressId?: string }) {
  const from = o.from ?? "sam@example.com";
  const to = `support@${t.slug}.test`;
  const rawKey = `ws/${t.workspaceId}/raw/2026/12/${crypto.randomUUID()}.eml`;
  await env.MAIL.put(rawKey, eml({ from, to, subject: o.subject, messageId: o.messageId, inReplyTo: o.inReplyTo, text: o.text }));
  const job: InboundJob = {
    workspaceId: t.workspaceId,
    appId: t.appId,
    addressId: o.addressId ?? t.addressId,
    rawKey,
    envelopeFrom: from,
    envelopeTo: to,
    authResults: "mx; dmarc=pass",
    receivedAt: o.at,
  };
  await clientFor(env, t.workspaceId).ingestInbound(t.workspaceId, job);
}

const firstThread = async (t: T) => (await listThreads(env, t.owner, { tab: "all" })).rows[0]!.threadId;

describe("the live mail page", { timeout: 60_000 }, () => {
  it("hears of new mail, replies and their delivery, but not of app mail no mailbox lists", async () => {
    const t = await tenant("rp-live");
    const stub = clientFor(env, t.workspaceId);
    const page = await openLive("mail", t.cookie);
    await arrive(t, { subject: "Order 1", messageId: "m1@x", text: "Where is it?", at: 1000 });
    await page.next();
    const { messageId } = await replyToThread(env, t.owner, { threadId: await firstThread(t), text: "On its way", idempotencyKey: "compose-live" });
    await page.next();
    await stub.claimSend(t.workspaceId, messageId);
    await stub.markSent(t.workspaceId, messageId, "0100sesid-live01");
    await page.next();

    const appMail = await runInDurableObject(stub, (o) => {
      const now = Date.now();
      const row = { appId: t.appId, direction: "out", stream: "transactional", status: "queued", threadId: "thr_app", toEmail: "sam@example.com", subject: "Receipt", createdAt: now, updatedAt: now } as const;
      return o.db.insert(schema.message).values(row as never).returning({ id: schema.message.id }).get().id;
    });
    expect(await stub.markSent(t.workspaceId, appMail, "0100sesid-live02")).toBe(true);
    page.socket.send("ping");
    await vi.waitFor(() => expect(page.heard).toContain("pong"));
    expect(page.heard).toEqual(["pong"]);
    page.socket.close();
  });

  it("hears of a sending campaign once a second at most, as the report page does", async () => {
    const t = await tenant("rp-live-campaign");
    const [mail, report] = [await openLive("mail", t.cookie), await openLive("campaigns", t.cookie)];
    await runInDurableObject(clientFor(env, t.workspaceId), (o) => {
      for (let i = 0; i < 500; i++) (o as unknown as { bump(id: string, delta: object): void }).bump("cmp_live", { sent: 1 });
    });
    await vi.waitFor(() => expect([mail.heard, report.heard]).toEqual([["campaigns"], ["campaigns"]]), 3_000);
    for (const { socket } of [mail, report]) socket.close();
  });

  it("opens each page's connection by its own permission", async () => {
    const t = await tenant("rp-live-access");
    const biller = await addMember(t.workspaceId, "rp-live-bill@example.com", "billing");
    for (const topic of ["mail", "campaigns"] as const) expect((await connectLive(topic, biller)).status).toBe(403);
  });
});

describe("replying to a conversation", { timeout: 60_000 }, () => {
  it("sends from the mailbox the mail arrived at, to the sender, inside the same conversation", async () => {
    const t = await tenant("rp-basic");
    await arrive(t, { subject: "Order 1", messageId: "m1@x", text: "Where is it?", at: 1000 });
    const threadId = await firstThread(t);

    const sent = await replyToThread(env, t.owner, { threadId, text: "On its way.\nThanks", idempotencyKey: "compose-1" });
    expect(sent.status).toBe("queued");

    const detail = await getThread(env, t.owner, threadId);
    expect(detail.messages.map((m) => [m.direction, m.text])).toEqual([["in", "Where is it?"], ["out", "On its way.\nThanks"]]);
    expect(detail.messages[1]).toMatchObject({ fromEmail: "support@rp-basic.test", toEmail: "sam@example.com", subject: "Re: Order 1", writtenBy: t.owner.userId });

    const claim = await clientFor(env, t.workspaceId).claimSend(t.workspaceId, sent.messageId);
    expect(claim.kind).toBe("send");
    if (claim.kind !== "send") return;
    expect(claim.request).toMatchObject({ from: "support@rp-basic.test", to: "sam@example.com", subject: "Re: Order 1" });
    expect(claim.request.headers).toEqual(expect.arrayContaining([{ name: "In-Reply-To", value: "<m1@x>" }, { name: "References", value: "<m1@x>" }]));
  });

  it("keeps a customer's answer to the sent reply in the same conversation", async () => {
    const t = await tenant("rp-thread");
    await arrive(t, { subject: "Order 1", messageId: "m1@x", text: "Where is it?", at: 1000 });
    const threadId = await firstThread(t);
    const sent = await replyToThread(env, t.owner, { threadId, text: "On its way", idempotencyKey: "compose-2" });
    await clientFor(env, t.workspaceId).claimSend(t.workspaceId, sent.messageId);
    await clientFor(env, t.workspaceId).markSent(t.workspaceId, sent.messageId, "0100sesid-000000");
    // Written to from a shared mailbox, and wrote in: one person.
    expect((await clientFor(env, t.workspaceId).listContacts(t.workspaceId, {})).rows).toHaveLength(1);

    await arrive(t, { subject: "Re: Order 1", messageId: "m2@x", inReplyTo: "0100sesid-000000@ap-south-1.amazonses.com", text: "Thanks!", at: 3000 });

    const rows = (await listThreads(env, t.owner, { tab: "all" })).rows;
    expect(rows).toHaveLength(1);
    expect((await getThread(env, t.owner, threadId)).messages).toHaveLength(3);
  });

  it("sends once when the same compose is submitted twice", async () => {
    const t = await tenant("rp-once");
    await arrive(t, { subject: "Order 1", messageId: "m1@x", text: "Hi", at: 1000 });
    const threadId = await firstThread(t);
    const a = await replyToThread(env, t.owner, { threadId, text: "One", idempotencyKey: "same" });
    const b = await replyToThread(env, t.owner, { threadId, text: "One", idempotencyKey: "same" });
    expect(b.messageId).toBe(a.messageId);
    expect((await getThread(env, t.owner, threadId)).messages).toHaveLength(2);
  });

  it("says why a mailbox that only receives cannot reply, and refuses the send", async () => {
    const t = await tenant("rp-inbox", "inbox");
    await arrive(t, { subject: "Order 1", messageId: "m1@x", text: "Hi", at: 1000 });
    const threadId = await firstThread(t);
    const detail = await getThread(env, t.owner, threadId);
    expect(detail.reply).toMatchObject({ allowed: false, reason: expect.stringContaining("only receives") });
    await expect(replyToThread(env, t.owner, { threadId, text: "Hello", idempotencyKey: "k" })).rejects.toMatchObject({ status: 400 });
  });

  it("offers a reply with its addresses when the mailbox can send", async () => {
    const t = await tenant("rp-offer");
    await arrive(t, { subject: "Order 1", messageId: "m1@x", text: "Hi", at: 1000 });
    const detail = await getThread(env, t.owner, await firstThread(t));
    expect(detail.reply).toEqual({ allowed: true, reason: null, from: "support@rp-offer.test", to: "sam@example.com" });
  });

  it("does not let a member without the mailbox grant reply to its conversations", async () => {
    const t = await tenant("rp-grant");
    await arrive(t, { subject: "Order 1", messageId: "m1@x", text: "Hi", at: 1000 });
    const threadId = await firstThread(t);
    const cookie = await addMember(t.workspaceId, "rp-grant-member@example.com", "member");
    const actor = await requireActor(env, headersFor(cookie));
    await expect(replyToThread(env, actor, { threadId, text: "Hello", idempotencyKey: "k" })).rejects.toMatchObject({ status: 404 });

    const [u] = await db.select({ id: user.id }).from(user).where(eq(user.email, "rp-grant-member@example.com"));
    const [m] = await db.select({ id: member.id }).from(member).where(and(eq(member.organizationId, t.workspaceId), eq(member.userId, u.id)));
    await createAddressGrant(env, { workspaceId: t.workspaceId, addressId: t.addressId, memberId: m.id });
    expect((await replyToThread(env, actor, { threadId, text: "Hello", idempotencyKey: "k2" })).status).toBe("queued");
  });

  it("refuses a role that cannot send mail", async () => {
    const t = await tenant("rp-role");
    await arrive(t, { subject: "Order 1", messageId: "m1@x", text: "Hi", at: 1000 });
    const threadId = await firstThread(t);
    const cookie = await addMember(t.workspaceId, "rp-role-billing@example.com", "billing");
    const actor = await requireActor(env, headersFor(cookie));
    await expect(replyToThread(env, actor, { threadId, text: "Hello", idempotencyKey: "k" })).rejects.toMatchObject({ status: 403 });
  });

  it("shows the reply box with who it goes to, or says why there is none", async () => {
    const page = async (t: T) => {
      const res = await SELF.fetch(`${ORIGIN}/mail?thread=${await firstThread(t)}`, { headers: { cookie: t.cookie } });
      expect(res.status).toBe(200);
      return res.text();
    };
    const open = await tenant("rp-ssr-open");
    await arrive(open, { subject: "Order 1", messageId: "m1@x", text: "Hi", at: 1000 });
    const openHtml = await page(open);
    expect(openHtml).toContain("Send reply");
    expect(openHtml).toContain("Attach");
    expect(openHtml).toContain("sam@example.com");
    expect(openHtml).toContain("support@rp-ssr-open.test");

    const closed = await tenant("rp-ssr-closed", "inbox");
    await arrive(closed, { subject: "Order 1", messageId: "m1@x", text: "Hi", at: 1000 });
    const closedHtml = await page(closed);
    expect(closedHtml).not.toContain("Send reply");
    expect(closedHtml).toContain("only receives mail");
  });

  it("answers from the mailbox the reader may use when one letter reached two mailboxes", async () => {
    const t = await tenant("rp-two");
    const { id: second } = await createAddress(env, { workspaceId: t.workspaceId, appId: t.appId, email: "vip@rp-two.test", kind: "both", canSend: true });
    await arrive(t, { subject: "Order 1", messageId: "m1@x", text: "Hi", at: 1000 });
    await arrive(t, { subject: "Order 1", messageId: "m1@x", text: "Hi", at: 1000, addressId: second });
    const threadId = await firstThread(t);

    const cookie = await addMember(t.workspaceId, "rp-two-member@example.com", "member");
    const actor = await requireActor(env, headersFor(cookie));
    const [u] = await db.select({ id: user.id }).from(user).where(eq(user.email, "rp-two-member@example.com"));
    const [m] = await db.select({ id: member.id }).from(member).where(and(eq(member.organizationId, t.workspaceId), eq(member.userId, u.id)));
    await createAddressGrant(env, { workspaceId: t.workspaceId, addressId: second, memberId: m.id });

    expect((await getThread(env, actor, threadId)).reply).toMatchObject({ allowed: true, from: "vip@rp-two.test" });
    const sent = await replyToThread(env, actor, { threadId, text: "Hello", idempotencyKey: "two-1" });
    const claim = await clientFor(env, t.workspaceId).claimSend(t.workspaceId, sent.messageId);
    expect(claim.kind === "send" && claim.request.from).toBe("vip@rp-two.test");
  });

  it("sends the formatted reply, with anything that could run script taken out", async () => {
    const t = await tenant("rp-html");
    await arrive(t, { subject: "Order 1", messageId: "m1@x", text: "Hi", at: 1000 });
    const threadId = await firstThread(t);
    const sent = await replyToThread(env, t.owner, {
      threadId,
      text: "Hello there",
      html: '<p>Hello <strong>there</strong></p><script>alert(1)</script><p onclick="x()">Bye</p>',
      idempotencyKey: "html-1",
    });
    const claim = await clientFor(env, t.workspaceId).claimSend(t.workspaceId, sent.messageId);
    if (claim.kind !== "send") throw new Error("expected a send");
    expect(claim.request.html).toContain("<strong>there</strong>");
    expect(claim.request.html).not.toMatch(/script|onclick/i);
    expect(claim.request.text).toBe("Hello there");
  });

  it("refuses a reply whose formatted body is empty once cleaned", async () => {
    const t = await tenant("rp-empty");
    await arrive(t, { subject: "Order 1", messageId: "m1@x", text: "Hi", at: 1000 });
    const threadId = await firstThread(t);
    await expect(
      replyToThread(env, t.owner, { threadId, text: "x", html: "<script>alert(1)</script>", idempotencyKey: "empty-1" }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("sends the files attached to a reply, up to three, each within the size limit", async () => {
    const t = await tenant("rp-files");
    await arrive(t, { subject: "Order 1", messageId: "m1@x", text: "Hi", at: 1000 });
    const threadId = await firstThread(t);
    const file = (name: string) => ({ filename: name, contentType: "text/plain", content: btoa(`file ${name}`) });

    const sent = await replyToThread(env, t.owner, { threadId, text: "See attached", attachments: [file("a.txt"), file("b.txt")], idempotencyKey: "files-1" });
    const claim = await clientFor(env, t.workspaceId).claimSend(t.workspaceId, sent.messageId);
    if (claim.kind !== "send") throw new Error("expected a send");
    expect(claim.request.attachments?.map((a) => a.filename)).toEqual(["a.txt", "b.txt"]);

    await expect(
      replyToThread(env, t.owner, { threadId, text: "Too many", attachments: ["1", "2", "3", "4"].map((n) => file(`${n}.txt`)), idempotencyKey: "files-2" }),
    ).rejects.toMatchObject({ status: 400 });
    const big = { filename: "big.bin", contentType: "application/octet-stream", content: "A".repeat(8 * 1024 * 1024) };
    await expect(replyToThread(env, t.owner, { threadId, text: "Too big", attachments: [big], idempotencyKey: "files-3" })).rejects.toMatchObject({ status: 400 });
  });
});

describe("thread summary write path", { timeout: 60_000 }, () => {
  type Row = { address_id: string; thread_id: string; message_count: number; has_sent: number; last_direction: string; last_written_by: string | null };
  const summary = (t: T) =>
    runInDurableObject(clientFor(env, t.workspaceId), (_i, state) => ({
      rows: state.storage.sql.exec<Row>("SELECT address_id, thread_id, message_count, has_sent, last_direction, last_written_by FROM thread_summary ORDER BY address_id, thread_id").toArray(),
      drift: summaryDrift(state.storage.sql),
    }));

  it("counts a later message of the same conversation", async () => {
    const t = await tenant("ts-more");
    await arrive(t, { subject: "Order 1", messageId: "m1@x", text: "Where is it?", at: 1000 });
    await arrive(t, { subject: "Re: Order 1", messageId: "m2@x", inReplyTo: "m1@x", text: "Hello?", at: 2000 });
    const { rows, drift } = await summary(t);
    expect(rows.map((r) => [r.address_id, r.message_count])).toEqual([[t.addressId, 2]]);
    expect(drift).toEqual([]);
  });

  it("keeps one row for the survivor when a late message merges two conversations", async () => {
    const t = await tenant("ts-merge");
    await arrive(t, { subject: "Re: Order 1", messageId: "m2@x", inReplyTo: "m0@x", text: "Two", at: 2000 });
    await arrive(t, { subject: "Re: Order 1", messageId: "m3@x", inReplyTo: "m0@x", text: "Three", at: 3000 });
    expect((await summary(t)).rows).toHaveLength(2);
    await arrive(t, { subject: "Order 1", messageId: "m0@x", text: "One", at: 1000 });
    const { rows, drift } = await summary(t);
    expect(rows.map((r) => r.message_count)).toEqual([3]);
    expect(drift).toEqual([]);
  });

  it("adds the second mailbox's row when the same letter reaches it too", async () => {
    const t = await tenant("ts-dup");
    const { id: second } = await createAddress(env, { workspaceId: t.workspaceId, appId: t.appId, email: "vip@ts-dup.test", kind: "inbox" });
    await arrive(t, { subject: "Order 1", messageId: "m1@x", text: "Where is it?", at: 1000 });
    await arrive(t, { subject: "Order 1", messageId: "m1@x", text: "Where is it?", at: 1000, addressId: second });
    const { rows, drift } = await summary(t);
    expect(rows.map((r) => r.address_id).sort()).toEqual([second, t.addressId].sort());
    expect(rows[0]!.thread_id).toBe(rows[1]!.thread_id);
    expect(drift).toEqual([]);
  });

  it("marks the conversation as sent and shows the reply as the last message", async () => {
    const t = await tenant("ts-reply");
    await arrive(t, { subject: "Order 1", messageId: "m1@x", text: "Where is it?", at: 1000 });
    const threadId = await firstThread(t);
    await replyToThread(env, t.owner, { threadId, text: "On its way", idempotencyKey: "ts-1" });
    const { rows, drift } = await summary(t);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ has_sent: 1, last_direction: "out", last_written_by: t.owner.userId, message_count: 2 });
    expect(drift).toEqual([]);
  });

  it("drops the rows of a conversation whose history is deleted", async () => {
    const t = await tenant("ts-del");
    await arrive(t, { subject: "Order 1", messageId: "m1@x", text: "Where is it?", at: 1000 });
    await runInDurableObject(clientFor(env, t.workspaceId), (_i, state) => {
      const ids = state.storage.sql.exec<{ id: string }>("SELECT id FROM message").toArray().map((r) => r.id);
      state.storage.transactionSync(() => deleteHistoryRows(state.storage.sql, ids));
    });
    const { rows, drift } = await summary(t);
    expect(rows).toEqual([]);
    expect(drift).toEqual([]);
  });

  it("takes the reply's row back when the send cannot be queued", async () => {
    const t = await tenant("ts-fail");
    await arrive(t, { subject: "Order 1", messageId: "m1@x", text: "Where is it?", at: 1000 });
    const threadId = await firstThread(t);
    vi.spyOn(env.SEND, "send").mockRejectedValue(new Error("queue down"));
    await expect(replyToThread(env, t.owner, { threadId, text: "On its way", idempotencyKey: "ts-fail-1" })).rejects.toMatchObject({ code: "queue_failed" });
    const { rows, drift } = await summary(t);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ has_sent: 0, last_direction: "in", message_count: 1 });
    expect(drift).toEqual([]);
  });

  it("delivers the same letter to two mailboxes at once and keeps one row each", async () => {
    const t = await tenant("ts-race");
    const { id: second } = await createAddress(env, { workspaceId: t.workspaceId, appId: t.appId, email: "vip@ts-race.test", kind: "inbox" });
    await Promise.all([
      arrive(t, { subject: "Order 1", messageId: "m1@x", text: "Where is it?", at: 1000 }),
      arrive(t, { subject: "Order 1", messageId: "m1@x", text: "Where is it?", at: 1000, addressId: second }),
    ]);
    const { rows, drift } = await summary(t);
    expect(rows.map((r) => r.address_id).sort()).toEqual([second, t.addressId].sort());
    expect(drift).toEqual([]);
  });

  it("rebuilds the rows after the thread backfill gives old mail a conversation", async () => {
    const t = await tenant("ts-backfill");
    await runInDurableObject(clientFor(env, t.workspaceId), (_i, state) => {
      for (const [id, at] of [["msg_old000000001", 100], ["msg_old000000002", 200]] as const) {
        state.storage.sql.exec(
          "INSERT INTO message (id, app_id, direction, stream, status, from_email, to_email, subject, text, address_id, created_at, updated_at) VALUES (?, ?, 'in', 'transactional', 'sent', 'sam@example.com', 'a@x', 'Old', 'old', ?, ?, ?)",
          id, t.appId, t.addressId, at, at,
        );
      }
    });
    await clientFor(env, t.workspaceId).backfillThreads(t.workspaceId);
    const { rows, drift } = await summary(t);
    expect(rows.map((r) => r.message_count)).toEqual([1, 1]);
    expect(drift).toEqual([]);
  });
});

describe("writing a new message", { timeout: 60_000 }, () => {
  it("starts a conversation in Sent from a mailbox that can send, and the first reply joins it", async () => {
    const t = await tenant("cm-basic");
    expect(await composeBoxes(env, t.owner)).toEqual([{ id: t.addressId, email: "support@cm-basic.test" }]);

    const sent = await composeMessage(env, t.owner, { addressId: t.addressId, to: "sam@example.com", subject: "Your order", text: "Hello Sam", idempotencyKey: "new-msg-1" });
    expect(sent.status).toBe("queued");

    const rows = (await listThreads(env, t.owner, { tab: "sent" })).rows;
    expect(rows.map((r) => r.threadId)).toEqual([sent.threadId]);
    const detail = await getThread(env, t.owner, sent.threadId);
    expect(detail.messages[0]).toMatchObject({ direction: "out", fromEmail: "support@cm-basic.test", toEmail: "sam@example.com", subject: "Your order", text: "Hello Sam", writtenBy: t.owner.userId });
  });

  it("sends once when the same message is submitted twice", async () => {
    const t = await tenant("cm-once");
    const input = { addressId: t.addressId, to: "sam@example.com", subject: "Hi", text: "One", idempotencyKey: "new-msg-same" };
    const a = await composeMessage(env, t.owner, input);
    const b = await composeMessage(env, t.owner, input);
    expect(b.messageId).toBe(a.messageId);
  });

  it("offers and accepts only mailboxes that can send", async () => {
    const t = await tenant("cm-inbox", "inbox");
    expect(await composeBoxes(env, t.owner)).toEqual([]);
    await expect(composeMessage(env, t.owner, { addressId: t.addressId, to: "sam@example.com", subject: "Hi", text: "Hello", idempotencyKey: "new-msg-in" })).rejects.toMatchObject({ status: 400 });
  });
});

describe("marking a conversation read or unread", { timeout: 60_000 }, () => {
  it("turns an opened conversation back to unread and read again", async () => {
    const t = await tenant("rd-toggle");
    await arrive(t, { subject: "Order 1", messageId: "m1@x", text: "Hi", at: 1000 });
    const threadId = await firstThread(t);
    const unread = async () => (await listThreads(env, t.owner, { tab: "all" })).rows[0]!.unread;

    await getThread(env, t.owner, threadId);
    expect(await unread()).toBe(false);
    await markThreadRead(env, t.owner, threadId, false);
    expect(await unread()).toBe(true);
    expect((await listThreads(env, t.owner, { tab: "unread" })).rows).toHaveLength(1);
    await markThreadRead(env, t.owner, threadId, true);
    expect(await unread()).toBe(false);
  });
});
