import { env, runInDurableObject, SELF } from "cloudflare:test";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { mailListDeps, parseMailSearch } from "../src/components/mail/mail-search";
import { requireActor } from "../src/console/actor";
import { createAddress, createAddressGrant, createPersonalAddress } from "../src/core/addresses";
import type { InboundJob } from "../src/core/jobs";
import { coreDb } from "../src/db/core/client";
import { workspaceProfile } from "../src/db/core/schema";
import { securityDb } from "../src/db/security/client";
import { app, member, user } from "../src/db/security/schema";
import { clientFor } from "../src/do/client";
import { CLIENT_MIGRATIONS, migrate } from "../src/do/migrations";
import { rebuildThreadSummaries, refreshThreadSummary, summaryDrift } from "../src/do/thread-summary";
import { PAGE_SIZE } from "../src/shared/limits";
import { listMessages } from "../src/services/inbox";
import { getCustomer, listCustomers, setCustomerLabels } from "../src/services/customers";
import { getThread, listThreads, mailRail } from "../src/services/mail";
import { newId } from "../src/shared/ids";
import { addMember, cookieFor, createWorkspace, headersFor, ORIGIN, setActive } from "./console-helpers";
import { applyMigrations } from "./migrate";

beforeAll(async () => {
  await applyMigrations();
});

const db = securityDb(env);

async function tenant(slug: string) {
  const cookie = await cookieFor(`${slug}-owner@example.com`, "user");
  const workspaceId = await createWorkspace(cookie, slug);
  await setActive(cookie, workspaceId);
  const [appA] = await db.insert(app).values({ workspaceId, name: "App A", slug: "a" }).returning();
  const [appB] = await db.insert(app).values({ workspaceId, name: "App B", slug: "b" }).returning();
  const owner = await requireActor(env, headersFor(cookie));
  return { workspaceId, appA: appA.id, appB: appB.id, owner, cookie };
}

async function inbox(workspaceId: string, appId: string, email: string): Promise<string> {
  const { id } = await createAddress(env, { workspaceId, appId, email, kind: "inbox" });
  return id;
}

async function memberOf(workspaceId: string, email: string, role: "member" | "billing") {
  const cookie = await addMember(workspaceId, email, role);
  const actor = await requireActor(env, headersFor(cookie));
  const [u] = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
  const [m] = await db
    .select({ id: member.id })
    .from(member)
    .where(and(eq(member.organizationId, workspaceId), eq(member.userId, u.id)));
  return { actor, userId: u.id, memberId: m.id, cookie };
}

function eml(opts: {
  from: string;
  to: string;
  subject: string;
  messageId: string;
  inReplyTo?: string;
  references?: string;
  text?: string;
  html?: string;
  auth?: string | null;
  forgedAuth?: string;
}): ArrayBuffer {
  const fromDomain = /@([^>\s]+)>?\s*$/.exec(opts.from)![1];
  const auth = opts.auth === undefined ? `mx; dmarc=pass header.from=${fromDomain}` : opts.auth;
  const headers = [
    ...(auth ? [`Authentication-Results: ${auth}`] : []),
    `From: ${opts.from}`,
    `To: ${opts.to}`,
    `Subject: ${opts.subject}`,
    `Message-ID: <${opts.messageId}>`,
    ...(opts.forgedAuth ? [`Authentication-Results: ${opts.forgedAuth}`] : []),
    ...(opts.inReplyTo ? [`In-Reply-To: <${opts.inReplyTo}>`] : []),
    ...(opts.references ? [`References: ${opts.references}`] : []),
    "Date: Tue, 01 Jul 2025 10:00:00 +0000",
  ];
  if (opts.html && opts.text) {
    const b = "b_test_boundary";
    return new TextEncoder().encode(
      [
        ...headers,
        `Content-Type: multipart/alternative; boundary="${b}"`,
        "",
        `--${b}`,
        "Content-Type: text/plain; charset=utf-8",
        "",
        opts.text,
        `--${b}`,
        "Content-Type: text/html; charset=utf-8",
        "",
        opts.html,
        `--${b}--`,
      ].join("\r\n"),
    ).buffer as ArrayBuffer;
  }
  if (opts.html) {
    return new TextEncoder().encode(
      [...headers, "Content-Type: text/html; charset=utf-8", "", opts.html].join("\r\n"),
    ).buffer as ArrayBuffer;
  }
  return new TextEncoder().encode(
    [...headers, "Content-Type: text/plain; charset=utf-8", "", opts.text ?? "Body"].join("\r\n"),
  ).buffer as ArrayBuffer;
}

async function deliverInbound(
  workspaceId: string,
  opts: {
    appId: string;
    addressId: string;
    to: string;
    from: string;
    subject: string;
    messageId: string;
    inReplyTo?: string;
    references?: string;
    text?: string;
    html?: string;
    auth?: string | null;
    forgedAuth?: string;
    receivedAt: number;
  },
) {
  const rawKey = `ws/${workspaceId}/raw/2026/12/${crypto.randomUUID()}.eml`;
  await env.MAIL.put(rawKey, eml(opts));
  const job: InboundJob = {
    workspaceId,
    appId: opts.appId,
    addressId: opts.addressId,
    rawKey,
    envelopeFrom: opts.from,
    envelopeTo: opts.to,
    authResults: opts.auth === undefined ? "mx; dmarc=pass" : opts.auth,
    receivedAt: opts.receivedAt,
  };
  return clientFor(env, workspaceId).ingestInbound(workspaceId, job);
}

describe("thread grouping and backfill", () => {
  it("groups multi-hop replies on arrival, ignores subject alone, and isolates apps", async () => {
    const t = await tenant("thr-group");
    const addrA = await inbox(t.workspaceId, t.appA, "a@thr-group.test");
    const addrB = await inbox(t.workspaceId, t.appB, "b@thr-group.test");

    const r1 = await deliverInbound(t.workspaceId, {
      appId: t.appA,
      addressId: addrA,
      to: "a@thr-group.test",
      from: "sam@example.com",
      subject: "Order 1",
      messageId: "m1@x",
      text: "First",
      receivedAt: 1000,
    });
    const r2 = await deliverInbound(t.workspaceId, {
      appId: t.appA,
      addressId: addrA,
      to: "a@thr-group.test",
      from: "sam@example.com",
      subject: "Re: Order 1",
      messageId: "m2@x",
      inReplyTo: "m1@x",
      text: "Second",
      receivedAt: 2000,
    });
    const r3 = await deliverInbound(t.workspaceId, {
      appId: t.appA,
      addressId: addrA,
      to: "a@thr-group.test",
      from: "sam@example.com",
      subject: "Re: Order 1",
      messageId: "m3@x",
      inReplyTo: "m2@x",
      text: "Third",
      receivedAt: 3000,
    });
    // Same subject, no In-Reply-To / References -> separate thread.
    const rSep = await deliverInbound(t.workspaceId, {
      appId: t.appA,
      addressId: addrA,
      to: "a@thr-group.test",
      from: "sam@example.com",
      subject: "Order 1",
      messageId: "m4@x",
      text: "Separate",
      receivedAt: 4000,
    });
    // Different app quoting m1@x -> separate thread.
    const rOtherApp = await deliverInbound(t.workspaceId, {
      appId: t.appB,
      addressId: addrB,
      to: "b@thr-group.test",
      from: "sam@example.com",
      subject: "Re: Order 1",
      messageId: "m5@x",
      inReplyTo: "m1@x",
      text: "Other app",
      receivedAt: 5000,
    });

    expect(r1.outcome).toBe("inserted");
    expect(r2.outcome).toBe("inserted");
    expect(r3.outcome).toBe("inserted");
    expect(rSep.outcome).toBe("inserted");
    expect(rOtherApp.outcome).toBe("inserted");

    const threads = await listThreads(env, t.owner, { tab: "all" });
    expect(threads.rows).toHaveLength(3);
    const main = threads.rows.find((r) => r.snippet === "Third")!;
    expect(main.messageCount).toBe(3);
    const detail = await getThread(env, t.owner, main.threadId);
    expect(detail.messages.map((m) => m.text)).toEqual(["First", "Second", "Third"]);
  });

  it("lists each sent campaign once on the first page of Sent, and nowhere else", async () => {
    const t = await tenant("sent-camp");
    await runInDurableObject(clientFor(env, t.workspaceId), (_instance, state) => {
      state.storage.sql.exec(
        `INSERT INTO campaign (id, app_id, name, status, subject, section, tags, recipients, delivered, opened, clicked, bounced, finished_at, created_at, updated_at)
         VALUES ('cmp_sentone0001', ?, 'Holiday notice', 'sent', 'We are closed', 'Notices', '["holiday"]', 120, 110, 40, 9, 4, 5000, 1, 1),
                ('cmp_draftone0001', ?, 'Not yet', 'draft', 'Soon', NULL, '[]', 0, 0, 0, 0, 0, NULL, 2, 2),
                ('cmp_emptyone0001', ?, 'Empty test', 'sent', 'Nobody', NULL, '[]', 0, 0, 0, 0, 0, 6000, 3, 3)`,
        t.appA,
        t.appA,
        t.appA,
      );
    });
    const sent = await listThreads(env, t.owner, { tab: "sent" });
    expect(sent.campaigns).toEqual([
      { id: "cmp_sentone0001", appId: t.appA, name: "Holiday notice", subject: "We are closed", section: "Notices", tags: ["holiday"], recipients: 120, sentAt: 5000 },
    ]);
    expect((await listThreads(env, t.owner, { tab: "all" })).campaigns).toEqual([]);
    expect((await listThreads(env, t.owner, { tab: "sent", appId: t.appB })).campaigns).toEqual([]);

    const info = await inbox(t.workspaceId, t.appA, "info@sent-camp.test");
    const other = await inbox(t.workspaceId, t.appA, "other@sent-camp.test");
    await runInDurableObject(clientFor(env, t.workspaceId), (_instance, state) => {
      state.storage.sql.exec("UPDATE campaign SET from_email = 'Info@sent-camp.test' WHERE id = 'cmp_sentone0001'");
    });
    expect((await listThreads(env, t.owner, { tab: "sent", addressId: info })).campaigns.map((c) => c.id)).toEqual(["cmp_sentone0001"]);
    expect((await listThreads(env, t.owner, { tab: "sent", addressId: other })).campaigns).toEqual([]);
    expect((await listThreads(env, t.owner, { tab: "sent" })).campaigns).toHaveLength(1);

    const tab = await listThreads(env, t.owner, { tab: "campaigns" });
    expect(tab.rows).toEqual([]);
    expect(tab.nextCursor).toBeNull();
    expect(tab.campaigns.map((c) => c.id)).toEqual(["cmp_sentone0001"]);
    expect((await listThreads(env, t.owner, { tab: "campaigns", addressId: other })).campaigns).toEqual([]);
  });

  it("gathers one customer's campaigns, app mail, replies and our replies into one conversation", async () => {
    const t = await tenant("cust-conv");
    await runInDurableObject(clientFor(env, t.workspaceId), (_instance, state) => {
      state.storage.sql.exec(
        `INSERT INTO campaign (id, app_id, name, status, subject, section, tags, created_at, updated_at)
         VALUES ('cmp_custone00001', ?, 'Holiday notice', 'sent', 'We are closed', 'Notices', '["holiday"]', 1, 1)`,
        t.appA,
      );
      const m = (id: string, direction: string, from: string | null, to: string | null, subject: string, at: number, extra = "NULL, NULL") =>
        state.storage.sql.exec(
          `INSERT INTO message (id, app_id, direction, stream, status, from_email, to_email, subject, created_at, updated_at, campaign_id, written_by)
           VALUES (?, ?, ?, 'tracked', ?, ?, ?, ?, ?, ?, ${extra})`,
          id, t.appA, direction, direction === "out" ? "sent" : "sent", from, to, subject, at, at,
        );
      m("msg_custcamp0001", "out", "info@x.test", "Sam@Example.com", "We are closed", 1000, "'cmp_custone00001', NULL");
      m("msg_custapp00001", "out", "info@x.test", "sam@example.com", "Order 7", 2000);
      m("msg_custin000001", "in", "sam@example.com", "info@x.test", "Re: We are closed", 3000);
      m("msg_custreply001", "out", "info@x.test", "sam@example.com", "Re: We are closed", 4000, "NULL, 'usr_someone'");
      m("msg_custother001", "out", "info@x.test", "jo@example.com", "We are closed", 1500, "'cmp_custone00001', NULL");
      m("msg_custfailed01", "out", "info@x.test", "lee@example.com", "We are closed", 1600, "'cmp_custone00001', NULL");
      state.storage.sql.exec("UPDATE message SET status = 'failed' WHERE id = 'msg_custfailed01'");
    });
    const list = await listCustomers(env, t.owner, {});
    expect(list.rows.map((r) => [r.email, r.messageCount, r.campaignCount])).toEqual([
      ["sam@example.com", 4, 1],
      ["jo@example.com", 1, 1],
    ]);
    const sam = await getCustomer(env, t.owner, "SAM@example.com");
    expect(sam.entries.map((e) => e.kind)).toEqual(["campaign", "app", "received", "reply"]);
    expect(sam.entries[0]).toMatchObject({ campaignName: "Holiday notice", section: "Notices", tags: ["holiday"], text: null });
    expect((await listCustomers(env, t.owner, { q: "jo@" })).rows).toHaveLength(1);
    await expect(getCustomer(env, t.owner, "nobody@example.com")).rejects.toThrow("not found");

    await setCustomerLabels(env, t.owner, "Sam@example.com", { section: " Regulars ", tags: ["VIP", "vip", "Pune"] });
    expect(await getCustomer(env, t.owner, "sam@example.com")).toMatchObject({ section: "Regulars", tags: ["vip", "pune"] });
    const filed = await listCustomers(env, t.owner, { tag: "vip" });
    expect(filed.rows.map((r) => [r.email, r.section, r.tags])).toEqual([["sam@example.com", "Regulars", ["vip", "pune"]]]);
    expect(filed.labels).toEqual({ sections: ["Regulars"], tags: ["pune", "vip"] });
    expect((await listCustomers(env, t.owner, { section: "Nope" })).rows).toEqual([]);
    await setCustomerLabels(env, t.owner, "sam@example.com", { section: null, tags: [] });
    expect((await listCustomers(env, t.owner, {})).labels).toEqual({ sections: [], tags: [] });
    await expect(setCustomerLabels(env, t.owner, "nobody@example.com", { section: "X", tags: [] })).rejects.toThrow("not found");
  });

  it("does not let a stranger's mail join or merge other people's threads", async () => {
    const t = await tenant("thr-spoof");
    const addr = await inbox(t.workspaceId, t.appA, "a@thr-spoof.test");
    const base = { appId: t.appA, addressId: addr, to: "a@thr-spoof.test" };
    await deliverInbound(t.workspaceId, { ...base, from: "sam@example.com", subject: "Order 1", messageId: "s1@x", text: "Sam one", receivedAt: 1000 });
    await deliverInbound(t.workspaceId, { ...base, from: "jo@example.com", subject: "Invoice", messageId: "j1@x", text: "Jo one", receivedAt: 2000 });
    await deliverInbound(t.workspaceId, {
      ...base,
      from: "evil@example.net",
      subject: "Re: Order 1",
      messageId: "e1@x",
      inReplyTo: "s1@x",
      references: "s1@x j1@x",
      text: "Gotcha",
      receivedAt: 3000,
    });
    await deliverInbound(t.workspaceId, { ...base, from: "sam@example.com", subject: "Re: Order 1", messageId: "s2@x", inReplyTo: "s1@x", text: "Sam two", receivedAt: 4000 });
    await deliverInbound(t.workspaceId, { ...base, from: "a@thr-spoof.test", subject: "Re: Order 1", messageId: "e2@x", inReplyTo: "s1@x", references: "s1@x j1@x", text: "Own address", receivedAt: 5000 });

    const threads = await listThreads(env, t.owner, { tab: "all" });
    expect(threads.rows).toHaveLength(4);
    const sam = threads.rows.find((r) => r.snippet === "Sam two")!;
    expect((await getThread(env, t.owner, sam.threadId)).messages.map((m) => m.text)).toEqual(["Sam one", "Sam two"]);
    const jo = threads.rows.find((r) => r.snippet === "Jo one")!;
    expect(jo.messageCount).toBe(1);
  });

  it("does not thread mail whose From address is not authenticated", async () => {
    const t = await tenant("thr-auth");
    const addr = await inbox(t.workspaceId, t.appA, "a@thr-auth.test");
    const base = { appId: t.appA, addressId: addr, to: "a@thr-auth.test", from: "sam@example.com" };
    await deliverInbound(t.workspaceId, { ...base, subject: "Order 1", messageId: "a1@x", text: "Real one", receivedAt: 1000 });
    await deliverInbound(t.workspaceId, { ...base, subject: "Re: Order 1", messageId: "a2@x", inReplyTo: "a1@x", text: "Forged", auth: "mx; dmarc=none", receivedAt: 2000 });
    await deliverInbound(t.workspaceId, { ...base, subject: "Re: Order 1", messageId: "a3@x", inReplyTo: "a1@x", text: "Misaligned", auth: "mx; spf=pass smtp.mailfrom=evil.net", receivedAt: 3000 });
    await deliverInbound(t.workspaceId, { ...base, subject: "Re: Order 1", messageId: "a4@x", inReplyTo: "a1@x", text: "Unknown", auth: null, receivedAt: 4000 });
    await deliverInbound(t.workspaceId, { ...base, subject: "Re: Order 1", messageId: "a5@x", inReplyTo: "a1@x", text: "Signed", auth: "mx; dkim=pass header.d=example.com", receivedAt: 5000 });
    await deliverInbound(t.workspaceId, { ...base, subject: "Re: Order 1", messageId: "a6@x", inReplyTo: "a1@x", text: "Self-declared", auth: "mx; dmarc=none", forgedAuth: "mx; dmarc=pass header.from=example.com", receivedAt: 6000 });

    const threads = await listThreads(env, t.owner, { tab: "all" });
    expect(threads.rows).toHaveLength(5);
    const real = threads.rows.find((r) => r.snippet === "Signed")!;
    expect((await getThread(env, t.owner, real.threadId)).messages.map((m) => m.text)).toEqual(["Real one", "Signed"]);
  });

  it("backfill does not let a stranger's old mail pull other people's mail into one thread", async () => {
    const t = await tenant("thr-bf-spoof");
    const addr = await inbox(t.workspaceId, t.appA, "in@thr-bf-spoof.test");
    const stub = clientFor(env, t.workspaceId);
    await stub.ping(t.workspaceId);

    await runInDurableObject(stub, (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("DROP TABLE IF EXISTS thread_summary");
      sql.exec("DROP TABLE IF EXISTS thread_read");
      sql.exec("DROP TABLE IF EXISTS message_mailbox");
      sql.exec("DROP INDEX IF EXISTS message_thread");
      sql.exec("DROP INDEX message_event_bounce");
      sql.exec("DROP INDEX IF EXISTS message_app_rfc");
      sql.exec("ALTER TABLE message DROP COLUMN thread_id");
      sql.exec("ALTER TABLE message DROP COLUMN written_by");
      sql.exec("ALTER TABLE message DROP COLUMN content_hash");
      for (const column of ["section", "tags"]) sql.exec(`ALTER TABLE campaign DROP COLUMN ${column}`);
      state.storage.kv.delete("mail_read_baseline");
      sql.exec("ALTER TABLE suppression DROP COLUMN app_id");
      sql.exec("ALTER TABLE webhook DROP COLUMN max_attempts");
      for (const table of ["topic", "topic_choice", "preference_undo", "app_page"]) sql.exec(`DROP TABLE ${table}`);
      for (const table of ["campaign", "automation", "message"]) sql.exec(`ALTER TABLE ${table} DROP COLUMN topic_id`);
      sql.exec("DROP TABLE template_version");
      for (const column of ["content", "rev", "undo", "sent_html", "sent_text"]) sql.exec(`ALTER TABLE campaign DROP COLUMN ${column}`);
      for (const column of ["content", "draft", "rev", "published_at", "published_version_id"]) sql.exec(`ALTER TABLE template DROP COLUMN ${column}`);
      state.storage.kv.put("schema_version", CLIENT_MIGRATIONS.length - 10);
      const insert = (from: string, rfc: string, inReplyTo: string | null, refs: string | null, at: number, auth: string | null = null) =>
        sql.exec(
          "INSERT INTO message (id, app_id, direction, stream, status, from_email, to_email, subject, text, address_id, rfc_message_id, in_reply_to, rfc_references, created_at, updated_at, auth_results) VALUES (?, ?, 'in', 'transactional', 'sent', ?, 'in@thr-bf-spoof.test', 'Topic', ?, ?, ?, ?, ?, ?, ?, ?)",
          newId("msg"), t.appA, from, `from ${from} at ${at}`, addr, rfc, inReplyTo, refs, at, at, auth,
        );
      insert("sam@example.com", "s1@x", null, null, 100);
      insert("jo@example.com", "j1@x", null, null, 200);
      insert("sam@example.com", "s2@x", "s1@x", null, 300);
      insert("evil@example.net", "e1@x", "s1@x", "s1@x j1@x", 400);
      insert("sam@example.com", "s3@x", "s1@x", null, 500, "mx; dmarc=none");
      migrate(state.storage);
      rebuildThreadSummaries(state.storage.sql);
    });

    const list = await listThreads(env, t.owner, { tab: "all" });
    expect(list.rows).toHaveLength(4);
    expect(list.rows.map((r) => r.messageCount).sort()).toEqual([1, 1, 1, 2]);
  });

  it("backfills pre-launch threads and marks pre-launch mail as read while keeping post-launch mail unread", async () => {
    const t = await tenant("thr-backfill");
    const addr = await inbox(t.workspaceId, t.appA, "in@thr-backfill.test");
    const stub = clientFor(env, t.workspaceId);
    await stub.ping(t.workspaceId);

    // Roll this DO back to the previous schema, as a live workspace has it before the upgrade.
    await runInDurableObject(stub, (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("DROP TABLE IF EXISTS thread_summary");
      sql.exec("DROP TABLE IF EXISTS thread_read");
      sql.exec("DROP TABLE IF EXISTS message_mailbox");
      sql.exec("DROP INDEX IF EXISTS message_thread");
      sql.exec("DROP INDEX message_event_bounce");
      sql.exec("DROP INDEX IF EXISTS message_app_rfc");
      sql.exec("ALTER TABLE message DROP COLUMN thread_id");
      sql.exec("ALTER TABLE message DROP COLUMN written_by");
      sql.exec("ALTER TABLE message DROP COLUMN content_hash");
      for (const column of ["section", "tags"]) sql.exec(`ALTER TABLE campaign DROP COLUMN ${column}`);
      state.storage.kv.delete("mail_read_baseline");
      sql.exec("ALTER TABLE suppression DROP COLUMN app_id");
      sql.exec("ALTER TABLE webhook DROP COLUMN max_attempts");
      for (const table of ["topic", "topic_choice", "preference_undo", "app_page"]) sql.exec(`DROP TABLE ${table}`);
      for (const table of ["campaign", "automation", "message"]) sql.exec(`ALTER TABLE ${table} DROP COLUMN topic_id`);
      sql.exec("DROP TABLE template_version");
      for (const column of ["content", "rev", "undo", "sent_html", "sent_text"]) sql.exec(`ALTER TABLE campaign DROP COLUMN ${column}`);
      for (const column of ["content", "draft", "rev", "published_at", "published_version_id"]) sql.exec(`ALTER TABLE template DROP COLUMN ${column}`);
      state.storage.kv.put("schema_version", CLIENT_MIGRATIONS.length - 10);

      sql.exec(
        "INSERT INTO message (id, app_id, direction, stream, status, from_email, to_email, subject, text, address_id, rfc_message_id, in_reply_to, rfc_references, created_at, updated_at) VALUES (?, ?, 'in', 'transactional', 'sent', 'c@x.com', 'in@thr-backfill.test', 'Pre', 'One', ?, 'pre1@x', NULL, NULL, 100, 100)",
        newId("msg"),
        t.appA,
        addr,
      );
      sql.exec(
        "INSERT INTO message (id, app_id, direction, stream, status, from_email, to_email, subject, text, address_id, rfc_message_id, in_reply_to, rfc_references, created_at, updated_at) VALUES (?, ?, 'in', 'transactional', 'sent', 'c@x.com', 'in@thr-backfill.test', 'Re: Pre', 'Two', ?, 'pre2@x', 'pre1@x', NULL, 200, 200)",
        newId("msg"),
        t.appA,
        addr,
      );
      sql.exec(
        "INSERT INTO message (id, app_id, direction, stream, status, from_email, to_email, subject, text, address_id, rfc_message_id, in_reply_to, rfc_references, created_at, updated_at) VALUES (?, ?, 'in', 'transactional', 'sent', 'c@x.com', 'in@thr-backfill.test', 'Re: Pre', 'Three', ?, 'pre3@x', 'pre2@x', NULL, 300, 300)",
        newId("msg"),
        t.appA,
        addr,
      );
      sql.exec(
        "INSERT INTO message (id, app_id, direction, stream, status, from_email, to_email, subject, text, address_id, rfc_message_id, in_reply_to, rfc_references, created_at, updated_at) VALUES (?, ?, 'out', 'transactional', 'sent', 'noreply@thr-backfill.test', 'c@x.com', 'API receipt', 'API body', NULL, NULL, NULL, NULL, 350, 350)",
        newId("msg"),
        t.appA,
      );

      migrate(state.storage);
      rebuildThreadSummaries(state.storage.sql);
    });

    const preList = await listThreads(env, t.owner, { tab: "all" });
    // API receipt without reply is excluded; the 3-message inbound chain is grouped into 1 read thread.
    expect(preList.rows).toHaveLength(1);
    expect(preList.rows[0].messageCount).toBe(3);
    expect(preList.rows[0].unread).toBe(false);
    expect(preList.unreadCount).toBe(0);

    // A new reply arriving after launch makes the thread unread again.
    await deliverInbound(t.workspaceId, {
      appId: t.appA,
      addressId: addr,
      to: "in@thr-backfill.test",
      from: "c@x.com",
      subject: "Re: Pre",
      messageId: "post4@x",
      inReplyTo: "pre3@x",
      text: "Four",
      receivedAt: 400,
    });
    const postList = await listThreads(env, t.owner, { tab: "all" });
    expect(postList.rows[0].messageCount).toBe(4);
    expect(postList.rows[0].unread).toBe(true);
    expect(postList.unreadCount).toBe(1);
  });
});

describe("mailbox visibility and multi-mailbox delivery", () => {
  it("hides another mailbox's conversation, snippet, subject and unread count from a member", async () => {
    const t = await tenant("vis-iso");
    const in1 = await inbox(t.workspaceId, t.appA, "support@vis-iso.test");
    const in2 = await inbox(t.workspaceId, t.appA, "vip@vis-iso.test");
    const m = await memberOf(t.workspaceId, "vis-member@example.com", "member");
    await createAddressGrant(env, { workspaceId: t.workspaceId, addressId: in1, memberId: m.memberId });

    await deliverInbound(t.workspaceId, {
      appId: t.appA,
      addressId: in1,
      to: "support@vis-iso.test",
      from: "a@example.com",
      subject: "Visible topic",
      messageId: "v1@x",
      text: "Visible snippet",
      receivedAt: 1000,
    });
    await deliverInbound(t.workspaceId, {
      appId: t.appA,
      addressId: in2,
      to: "vip@vis-iso.test",
      from: "secret@example.com",
      subject: "Secret VIP topic",
      messageId: "s1@x",
      text: "Secret VIP snippet",
      receivedAt: 2000,
    });
    // Also add an ungranted reply inside the visible thread: member must not see its snippet, time, or unread bump.
    await deliverInbound(t.workspaceId, {
      appId: t.appA,
      addressId: in2,
      to: "vip@vis-iso.test",
      from: "a@example.com",
      subject: "Re: Visible topic",
      messageId: "v2-hidden@x",
      inReplyTo: "v1@x",
      text: "Hidden follow-up",
      receivedAt: 3000,
    });

    const ownerList = await listThreads(env, t.owner, { tab: "all" });
    expect(ownerList.rows).toHaveLength(2);
    expect(ownerList.unreadCount).toBe(2);

    const memberList = await listThreads(env, m.actor, { tab: "all" });
    expect(memberList.rows).toHaveLength(1);
    expect(memberList.unreadCount).toBe(1);
    expect(memberList.rows[0].subject).toBe("Visible topic");
    expect(memberList.rows[0].snippet).toBe("Visible snippet");
    expect(memberList.rows[0].lastAt).toBe(1000);
    expect(memberList.rows[0].messageCount).toBe(1);

    const secretThread = ownerList.rows.find((r) => r.subject === "Secret VIP topic")!;
    await expect(getThread(env, m.actor, secretThread.threadId)).rejects.toMatchObject({ status: 404 });

    // Once member opens the visible thread at 1000, the hidden reply at 3000 does not re-unread it.
    await getThread(env, m.actor, memberList.rows[0].threadId);
    const afterRead = await listThreads(env, m.actor, { tab: "all" });
    expect(afterRead.unreadCount).toBe(0);
    expect(afterRead.rows[0].unread).toBe(false);
  });

  it("records every mailbox that received a message so a member with only the second mailbox sees it without leaking the first", async () => {
    const t = await tenant("multi-mbx");
    const in1 = await inbox(t.workspaceId, t.appA, "first@multi-mbx.test");
    const in2 = await inbox(t.workspaceId, t.appA, "second@multi-mbx.test");
    const m = await memberOf(t.workspaceId, "multi-member@example.com", "member");
    await createAddressGrant(env, { workspaceId: t.workspaceId, addressId: in2, memberId: m.memberId });

    const first = await deliverInbound(t.workspaceId, {
      appId: t.appA,
      addressId: in1,
      to: "first@multi-mbx.test, second@multi-mbx.test",
      from: "cust@example.com",
      subject: "Delivered to two",
      messageId: "shared@x",
      text: "Shared copy",
      receivedAt: 1000,
    });
    const second = await deliverInbound(t.workspaceId, {
      appId: t.appA,
      addressId: in2,
      to: "first@multi-mbx.test, second@multi-mbx.test",
      from: "cust@example.com",
      subject: "Delivered to two",
      messageId: "shared@x",
      text: "Shared copy",
      receivedAt: 1001,
    });
    expect(first.outcome).toBe("inserted");
    expect(second.outcome).toBe("duplicate");

    const list = await listThreads(env, m.actor, { tab: "all" });
    expect(list.rows).toHaveLength(1);
    expect(list.rows[0].mailboxEmail).toBe("second@multi-mbx.test");
    const detail = await getThread(env, m.actor, list.rows[0].threadId);
    expect(detail.mailboxEmails).toEqual(["second@multi-mbx.test"]);
  });

  it("does not let a reused Message-ID open another mailbox's letter", async () => {
    const t = await tenant("spoof-id");
    const in1 = await inbox(t.workspaceId, t.appA, "vip@spoof-id.test");
    const in2 = await inbox(t.workspaceId, t.appA, "desk@spoof-id.test");
    const m = await memberOf(t.workspaceId, "spoof-member@example.com", "member");
    await createAddressGrant(env, { workspaceId: t.workspaceId, addressId: in2, memberId: m.memberId });

    const base = { appId: t.appA, from: "cust@example.com", subject: "Salary", messageId: "reused@x" };
    await deliverInbound(t.workspaceId, { ...base, addressId: in1, to: "vip@spoof-id.test", text: "Private figures", receivedAt: 1000 });
    const copy = await deliverInbound(t.workspaceId, { ...base, addressId: in2, to: "desk@spoof-id.test", text: "anything", receivedAt: 1001 });

    expect(copy.outcome).toBe("duplicate");
    expect((await listThreads(env, m.actor, { tab: "all" })).rows).toEqual([]);
  });

  it("keeps API outbound rows out of Mail unless replied to, and hides console-written mail from ungranted members and billing", async () => {
    const t = await tenant("console-vis");
    const in1 = await inbox(t.workspaceId, t.appA, "desk@console-vis.test");
    const m = await memberOf(t.workspaceId, "cvis-m@example.com", "member");
    const b = await memberOf(t.workspaceId, "cvis-b@example.com", "billing");

    await runInDurableObject(clientFor(env, t.workspaceId), (_i, state) => {
      state.storage.sql.exec(
        "INSERT INTO message (id, app_id, direction, stream, status, from_email, to_email, subject, text, rfc_message_id, thread_id, created_at, updated_at) VALUES ('msg_api_only0001', ?, 'out', 'transactional', 'sent', 'noreply@x.test', 'u@x.com', 'API only', 'hi', 'api1@x', 'thr_api_only0001', 100, 100)",
        t.appA,
      );
      state.storage.sql.exec(
        "INSERT INTO message (id, app_id, direction, stream, status, from_email, to_email, subject, text, address_id, written_by, thread_id, created_at, updated_at) VALUES ('msg_con_only0001', ?, 'out', 'transactional', 'sent', 'desk@console-vis.test', 'u@x.com', 'Console note', 'Written in console', ?, ?, 'thr_con_only0001', 200, 200)",
        t.appA,
        in1,
        t.owner.userId,
      );
      rebuildThreadSummaries(state.storage.sql);
    });

    // API-only thread stays out of Mail; console-written thread shows in Sent and All for owner.
    const ownerAll = await listThreads(env, t.owner, { tab: "all" });
    expect(ownerAll.rows.map((r) => r.threadId)).toEqual(["thr_con_only0001"]);
    const ownerSent = await listThreads(env, t.owner, { tab: "sent" });
    expect(ownerSent.rows.map((r) => r.threadId)).toEqual(["thr_con_only0001"]);
    await expect(getThread(env, t.owner, "thr_api_only0001")).rejects.toMatchObject({ status: 404 });

    // Member without grant on in1 cannot see console-written outbound in Mail or delivery log.
    expect((await listThreads(env, m.actor, { tab: "all" })).rows).toEqual([]);
    expect((await listMessages(env, m.actor, { direction: "out" })).rows.map((r) => r.id)).toEqual(["msg_api_only0001"]);

    // Billing cannot access Mail, and cannot see console-written mail in delivery log.
    await expect(listThreads(env, b.actor, { tab: "all" })).rejects.toMatchObject({ status: 403 });
    expect((await listMessages(env, b.actor, { direction: "out" })).rows.map((r) => r.id)).toEqual(["msg_api_only0001"]);

    // Once someone replies to the API message into in1, the API thread appears in Mail with both messages.
    await deliverInbound(t.workspaceId, {
      appId: t.appA,
      addressId: in1,
      to: "desk@console-vis.test",
      from: "u@x.com",
      subject: "Re: API only",
      messageId: "reply1@x",
      inReplyTo: "api1@x",
      text: "Thanks!",
      receivedAt: 300,
    });
    const afterReply = await listThreads(env, t.owner, { tab: "all" });
    expect(afterReply.rows.map((r) => r.threadId)).toEqual(["thr_api_only0001", "thr_con_only0001"]);
    const apiThread = await getThread(env, t.owner, "thr_api_only0001");
    expect(apiThread.messages.map((msg) => msg.text)).toEqual(["hi", "Thanks!"]);
  });

  it("respects adminsReadPersonal = false for personal mailboxes", async () => {
    const t = await tenant("pers-vis");
    const m = await memberOf(t.workspaceId, "pers-m@example.com", "member");
    const personalId = await createPersonalAddress(env, {
      workspaceId: t.workspaceId,
      appId: t.appA,
      email: "m@pers-vis.test",
      ownerUserId: m.userId,
      displayName: "Member",
    });
    await coreDb(env)
      .update(workspaceProfile)
      .set({ adminsReadPersonal: false })
      .where(eq(workspaceProfile.workspaceId, t.workspaceId));

    await deliverInbound(t.workspaceId, {
      appId: t.appA,
      addressId: personalId,
      to: "m@pers-vis.test",
      from: "friend@example.com",
      subject: "Private",
      messageId: "priv@x",
      text: "Private note",
      receivedAt: 1000,
    });

    expect((await listThreads(env, t.owner, { tab: "all" })).rows).toEqual([]);
    const memberList = await listThreads(env, m.actor, { tab: "all" });
    expect(memberList.rows).toHaveLength(1);
    expect(memberList.rows[0].subject).toBe("Private");
  });
});

describe("unread per person", () => {
  it("tracks read state independently per user and updates when opening a thread or receiving a reply", async () => {
    const t = await tenant("unread-user");
    const addr = await inbox(t.workspaceId, t.appA, "team@unread-user.test");
    const m = await memberOf(t.workspaceId, "unread-m@example.com", "member");
    await createAddressGrant(env, { workspaceId: t.workspaceId, addressId: addr, memberId: m.memberId });

    await deliverInbound(t.workspaceId, {
      appId: t.appA,
      addressId: addr,
      to: "team@unread-user.test",
      from: "c1@example.com",
      subject: "Thread One",
      messageId: "u1@x",
      text: "First",
      receivedAt: 1000,
    });
    await deliverInbound(t.workspaceId, {
      appId: t.appA,
      addressId: addr,
      to: "team@unread-user.test",
      from: "c2@example.com",
      subject: "Thread Two",
      messageId: "u2@x",
      text: "Second",
      receivedAt: 2000,
    });

    const ownerBefore = await listThreads(env, t.owner, { tab: "all" });
    const memberBefore = await listThreads(env, m.actor, { tab: "all" });
    expect(ownerBefore.unreadCount).toBe(2);
    expect(memberBefore.unreadCount).toBe(2);

    const thr1 = ownerBefore.rows.find((r) => r.subject === "Thread One")!.threadId;
    await getThread(env, t.owner, thr1);

    const ownerAfter = await listThreads(env, t.owner, { tab: "unread" });
    const memberAfter = await listThreads(env, m.actor, { tab: "unread" });
    expect(ownerAfter.unreadCount).toBe(1);
    expect(ownerAfter.rows.map((r) => r.subject)).toEqual(["Thread Two"]);
    expect(memberAfter.unreadCount).toBe(2);

    // New inbound reply on Thread One makes it unread for the owner again.
    await deliverInbound(t.workspaceId, {
      appId: t.appA,
      addressId: addr,
      to: "team@unread-user.test",
      from: "c1@example.com",
      subject: "Re: Thread One",
      messageId: "u1b@x",
      inReplyTo: "u1@x",
      text: "Follow up",
      receivedAt: 3000,
    });
    const ownerAgain = await listThreads(env, t.owner, { tab: "unread" });
    expect(ownerAgain.unreadCount).toBe(2);
  });
});

describe("Mail SSR and navigation", { timeout: 60_000 }, () => {
  it("replaces the Received tab with a single Mail nav item and renders bubbles, cards, quoted folding and links", async () => {
    const t = await tenant("mail-ssr");
    const addr = await inbox(t.workspaceId, t.appA, "hello@mail-ssr.test");
    await deliverInbound(t.workspaceId, {
      appId: t.appA,
      addressId: addr,
      to: "hello@mail-ssr.test",
      from: "Sam Carter <sam@example.com>",
      subject: "Order status",
      messageId: "ssr1@x",
      text: "Check https://example.com/order.\n\nOn Tue, Sam wrote:\n> Previous note",
      html: "<p>Check https://example.com/order.</p>",
      receivedAt: 1000,
    });
    await deliverInbound(t.workspaceId, {
      appId: t.appA,
      addressId: addr,
      to: "hello@mail-ssr.test",
      from: "Sam Carter <sam@example.com>",
      subject: "Re: Order status",
      messageId: "ssr2@x",
      inReplyTo: "ssr1@x",
      text: "Receipt attached",
      html: '<table><tr><td>Receipt</td></tr></table><img src="https://track.example/pixel.png">',
      receivedAt: 2000,
    });

    const listRes = await SELF.fetch(`${ORIGIN}/mail`, { headers: { cookie: t.cookie } });
    expect(listRes.status).toBe(200);
    const listHtml = await listRes.text();
    expect(listHtml).toContain('href="/mail"');
    expect(listHtml).not.toContain('href="/messages?dir=in"');
    expect(listHtml).toContain("Order status");
    expect(listHtml).toContain('aria-label="Unread"');
    // Under the sidebar breakpoint the list header carries the folder switch itself.
    expect(listHtml).toContain('aria-label="Mail folder"');
    expect(listHtml).toContain('href="/mail?tab=sent"');

    const { rows } = await listThreads(env, t.owner, { tab: "all" });
    const openRes = await SELF.fetch(`${ORIGIN}/mail?thread=${rows[0].threadId}`, { headers: { cookie: t.cookie } });
    expect(openRes.status).toBe(200);
    const openHtml = await openRes.text();
    expect(openHtml).toContain("Show quoted text");
    expect(openHtml).toContain("Show original");
    expect(openHtml).toContain('href="https://example.com/order"');
    // Text first: the HTML card (and its sandboxed frame and image prompt) appears only in Mail view or after "Show original".
    expect(openHtml).not.toContain("Show images");
    expect(openHtml).not.toContain("allow-scripts");
    expect(openHtml).toContain("Mail view");
    expect(openHtml).toContain("Details");
    // Phase 2 is read-only: no reply composer.
    expect(openHtml).not.toContain("Send reply");

    // Billing sees denied state on /mail and no Mail nav link.
    const b = await memberOf(t.workspaceId, "mail-ssr-billing@example.com", "billing");
    const billingRes = await SELF.fetch(`${ORIGIN}/mail`, { headers: { cookie: b.cookie } });
    expect(billingRes.status).toBe(200);
    const billingHtml = await billingRes.text();
    expect(billingHtml).toContain("Not available to your role");
    expect(billingHtml).not.toContain('href="/mail"');
  });

  it("keeps draft preview sandbox='' and renders clickable links on plain-text message detail", async () => {
    const t = await tenant("draft-sandbox");
    const tpl = await clientFor(env, t.workspaceId).createTemplate(t.workspaceId, t.appA, {
      name: "Draft check",
      event: "draft_check",
      subject: "S",
      html: "<p>Draft</p>",
      text: "Draft",
    });
    const tplHtml = await (await SELF.fetch(`${ORIGIN}/templates/${tpl.id}`, { headers: { cookie: t.cookie } })).text();
    expect(tplHtml).toContain('sandbox=""');

    const addr = await inbox(t.workspaceId, t.appA, "in@draft-sandbox.test");
    const res = await deliverInbound(t.workspaceId, {
      appId: t.appA,
      addressId: addr,
      to: "in@draft-sandbox.test",
      from: "a@example.com",
      subject: "Plain link",
      messageId: "plainlink@x",
      text: "Open https://example.com/help",
      receivedAt: 1000,
    });
    if (res.outcome !== "inserted") throw new Error("expected insert");
    const msgHtml = await (await SELF.fetch(`${ORIGIN}/messages/${res.messageId}`, { headers: { cookie: t.cookie } })).text();
    expect(msgHtml).toContain('href="https://example.com/help"');
    expect(msgHtml).toContain('target="_blank"');
  });
});

describe("mailListDeps", () => {
  it("leaves the open conversation out, so choosing one does not reload the list", () => {
    const a = mailListDeps(parseMailSearch({ tab: "unread", appId: "app_1", thread: "thr_1" }));
    const b = mailListDeps(parseMailSearch({ tab: "unread", appId: "app_1", thread: "thr_2" }));
    expect(a).toEqual(b);
    expect(a).toEqual({ tab: "unread", appId: "app_1", addressId: undefined, cursor: undefined });
  });
});

describe("parseMailSearch", () => {
  it("normalizes tab and drops invalid search parameters", () => {
    expect(parseMailSearch({ tab: "bogus", thread: 123 })).toEqual({
      tab: "all",
      thread: undefined,
      appId: undefined,
      addressId: undefined,
      cursor: undefined,
    });
    expect(parseMailSearch({ tab: "unread", thread: "thr_1", appId: "app_1" })).toEqual({
      tab: "unread",
      thread: "thr_1",
      appId: "app_1",
      addressId: undefined,
      cursor: undefined,
    });
  });
});

describe("mail rail", () => {
  it("lists only the mailboxes a member is granted, with unread counts", async () => {
    const t = await tenant("rail-grant");
    const in1 = await inbox(t.workspaceId, t.appA, "support@rail-grant.test");
    const in2 = await inbox(t.workspaceId, t.appA, "vip@rail-grant.test");
    const m = await memberOf(t.workspaceId, "rail-member@example.com", "member");
    await createAddressGrant(env, { workspaceId: t.workspaceId, addressId: in1, memberId: m.memberId });
    await deliverInbound(t.workspaceId, { appId: t.appA, addressId: in1, to: "support@rail-grant.test", from: "a@example.com", subject: "One", messageId: "r1@x", text: "one", receivedAt: 1000 });
    await deliverInbound(t.workspaceId, { appId: t.appA, addressId: in2, to: "vip@rail-grant.test", from: "b@example.com", subject: "Two", messageId: "r2@x", text: "two", receivedAt: 2000 });

    expect(await mailRail(env, m.actor)).toEqual({ mailboxes: [{ id: in1, email: "support@rail-grant.test", unread: 1 }], unread: 1 });
    const owner = await mailRail(env, t.owner);
    expect(owner.unread).toBe(2);
    expect(owner.mailboxes.map((b) => b.email)).toEqual(["support@rail-grant.test", "vip@rail-grant.test"]);
  });

  it("shows a mailbox with no unread mail as unread 0", async () => {
    const t = await tenant("rail-zero");
    const in1 = await inbox(t.workspaceId, t.appA, "hi@rail-zero.test");
    await deliverInbound(t.workspaceId, { appId: t.appA, addressId: in1, to: "hi@rail-zero.test", from: "a@example.com", subject: "Hello", messageId: "z1@x", text: "hello", receivedAt: 1000 });
    const [row] = (await listThreads(env, t.owner, { tab: "all" })).rows;
    await getThread(env, t.owner, row.threadId);
    expect(await mailRail(env, t.owner)).toEqual({ mailboxes: [{ id: in1, email: "hi@rail-zero.test", unread: 0 }], unread: 0 });
  });

  it("leaves another member's personal mailbox out for an admin who cannot read personal mail", async () => {
    const t = await tenant("rail-pers");
    const m = await memberOf(t.workspaceId, "rail-pers-m@example.com", "member");
    const personalId = await createPersonalAddress(env, { workspaceId: t.workspaceId, appId: t.appA, email: "m@rail-pers.test", ownerUserId: m.userId, displayName: "Member" });
    await coreDb(env).update(workspaceProfile).set({ adminsReadPersonal: false }).where(eq(workspaceProfile.workspaceId, t.workspaceId));
    expect((await mailRail(env, t.owner)).mailboxes).toEqual([]);
    expect((await mailRail(env, m.actor)).mailboxes.map((b) => b.id)).toEqual([personalId]);
  });

  it("follows the app scope: only that app's mailboxes and unread mail", async () => {
    const t = await tenant("rail-app");
    const inA = await inbox(t.workspaceId, t.appA, "a@rail-app.test");
    const inB = await inbox(t.workspaceId, t.appB, "b@rail-app.test");
    await deliverInbound(t.workspaceId, { appId: t.appA, addressId: inA, to: "a@rail-app.test", from: "x@example.com", subject: "A", messageId: "pa@x", text: "a", receivedAt: 1000 });
    await deliverInbound(t.workspaceId, { appId: t.appB, addressId: inB, to: "b@rail-app.test", from: "y@example.com", subject: "B", messageId: "pb@x", text: "b", receivedAt: 2000 });
    expect(await mailRail(env, t.owner, { appId: t.appA })).toEqual({ mailboxes: [{ id: inA, email: "a@rail-app.test", unread: 1 }], unread: 1 });
    expect((await mailRail(env, t.owner)).unread).toBe(2);
  });

  it("matches the list's own unread count for every mailbox and for all of them", async () => {
    const t = await tenant("rail-match");
    const ids = [await inbox(t.workspaceId, t.appA, "a@rail-match.test"), await inbox(t.workspaceId, t.appA, "b@rail-match.test"), await inbox(t.workspaceId, t.appB, "c@rail-match.test")];
    for (let i = 0; i < 7; i++) {
      const addressId = ids[i % 3];
      await deliverInbound(t.workspaceId, { appId: i % 3 === 2 ? t.appB : t.appA, addressId, to: "x@rail-match.test", from: `s${i}@example.com`, subject: `S${i}`, messageId: `m${i}@x`, text: `t${i}`, receivedAt: 1000 + i });
    }
    const { rows } = await listThreads(env, t.owner, { tab: "all" });
    await getThread(env, t.owner, rows[0].threadId);
    await getThread(env, t.owner, rows[4].threadId);
    const rail = await mailRail(env, t.owner);
    expect(rail.unread).toBe((await listThreads(env, t.owner, { tab: "all" })).unreadCount);
    for (const b of rail.mailboxes) {
      expect(b.unread, b.email).toBe((await listThreads(env, t.owner, { tab: "all", addressId: b.id })).unreadCount);
    }
    expect(rail.unread).toBe(5);
  });

  it("returns no rows and no count for an addressId the reader cannot read", async () => {
    const t = await tenant("rail-deny");
    const in1 = await inbox(t.workspaceId, t.appA, "open@rail-deny.test");
    const in2 = await inbox(t.workspaceId, t.appA, "secret@rail-deny.test");
    const m = await memberOf(t.workspaceId, "rail-deny-m@example.com", "member");
    await createAddressGrant(env, { workspaceId: t.workspaceId, addressId: in1, memberId: m.memberId });
    await deliverInbound(t.workspaceId, { appId: t.appA, addressId: in2, to: "secret@rail-deny.test", from: "x@example.com", subject: "Secret", messageId: "d1@x", text: "secret", receivedAt: 1000 });
    const list = await listThreads(env, m.actor, { tab: "all", addressId: in2 });
    expect(list.rows).toEqual([]);
    expect(list.unreadCount).toBe(0);
  });
});

describe("thread summary", () => {
  type Row = { address_id: string; thread_id: string; message_count: number; last_at: number; last_in_at: number | null; has_sent: number };
  const summary = (workspaceId: string) =>
    runInDurableObject(clientFor(env, workspaceId), (_i, state) => ({
      rows: state.storage.sql.exec<Row>("SELECT address_id, thread_id, message_count, last_at, last_in_at, has_sent FROM thread_summary ORDER BY address_id, thread_id").toArray(),
      drift: summaryDrift(state.storage.sql),
    }));

  it("holds one row per mailbox and conversation", async () => {
    const t = await tenant("sum-basic");
    const in1 = await inbox(t.workspaceId, t.appA, "hi@sum-basic.test");
    await deliverInbound(t.workspaceId, { appId: t.appA, addressId: in1, to: "hi@sum-basic.test", from: "a@example.com", subject: "Hello", messageId: "sb1@x", text: "hello", receivedAt: 1000 });
    const { rows, drift } = await summary(t.workspaceId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ address_id: in1, message_count: 1, last_at: 1000, last_in_at: 1000, has_sent: 0 });
    expect(drift).toEqual([]);
  });

  it("files a message that has no mailbox under the empty address", async () => {
    const t = await tenant("sum-none");
    const stub = clientFor(env, t.workspaceId);
    await runInDurableObject(stub, (_i, state) => {
      state.storage.sql.exec("INSERT INTO message (id, app_id, direction, stream, status, thread_id, created_at, updated_at) VALUES ('msg_none00000001', ?, 'in', 'transactional', 'sent', 'thr_none', 5, 5)", t.appA);
      rebuildThreadSummaries(state.storage.sql);
    });
    const { rows, drift } = await summary(t.workspaceId);
    expect(rows.map((r) => [r.address_id, r.thread_id])).toEqual([["", "thr_none"]]);
    expect(drift).toEqual([]);
  });

  it("restores every row from the messages", async () => {
    const t = await tenant("sum-rebuild");
    const in1 = await inbox(t.workspaceId, t.appA, "hi@sum-rebuild.test");
    await deliverInbound(t.workspaceId, { appId: t.appA, addressId: in1, to: "hi@sum-rebuild.test", from: "a@example.com", subject: "Hello", messageId: "sr1@x", text: "hello", receivedAt: 1000 });
    await runInDurableObject(clientFor(env, t.workspaceId), (_i, state) => {
      state.storage.sql.exec("DELETE FROM thread_summary");
      expect(summaryDrift(state.storage.sql)).toHaveLength(1);
      rebuildThreadSummaries(state.storage.sql);
    });
    const { rows, drift } = await summary(t.workspaceId);
    expect(rows).toHaveLength(1);
    expect(drift).toEqual([]);
  });

  it("names a row whose values no longer match its messages", async () => {
    const t = await tenant("sum-drift");
    const in1 = await inbox(t.workspaceId, t.appA, "hi@sum-drift.test");
    await deliverInbound(t.workspaceId, { appId: t.appA, addressId: in1, to: "hi@sum-drift.test", from: "a@example.com", subject: "Hello", messageId: "sd1@x", text: "hello", receivedAt: 1000 });
    await runInDurableObject(clientFor(env, t.workspaceId), (_i, state) => {
      state.storage.sql.exec("UPDATE thread_summary SET last_at = 9");
    });
    const { rows, drift } = await summary(t.workspaceId);
    expect(drift).toEqual([`${in1}|${rows[0].thread_id}`]);
  });

  it("leaves out mail that no person wrote and nobody received", async () => {
    const t = await tenant("sum-api");
    await runInDurableObject(clientFor(env, t.workspaceId), (_i, state) => {
      state.storage.sql.exec("INSERT INTO message (id, app_id, direction, stream, status, thread_id, created_at, updated_at) VALUES ('msg_api000000001', ?, 'out', 'transactional', 'sent', 'thr_api', 5, 5)", t.appA);
      rebuildThreadSummaries(state.storage.sql);
    });
    const { rows, drift } = await summary(t.workspaceId);
    expect(rows).toEqual([]);
    expect(drift).toEqual([]);
  });
});

describe("thread summary reads", { timeout: 60_000 }, () => {
  type Seed = { threadId: string; appId: string; addressIds: string[]; at: number; text: string; direction?: "in" | "out"; writtenBy?: string };
  const seed = (workspaceId: string, o: Seed) =>
    runInDurableObject(clientFor(env, workspaceId), (_i, state) => {
      const sql = state.storage.sql;
      state.storage.transactionSync(() => {
        const id = newId("msg");
        const dir = o.direction ?? "in";
        sql.exec(
          "INSERT INTO message (id, app_id, direction, stream, status, from_email, to_email, subject, text, address_id, written_by, thread_id, created_at, updated_at) VALUES (?, ?, ?, 'transactional', 'sent', ?, ?, 'Subject', ?, ?, ?, ?, ?, ?)",
          id, o.appId, dir, dir === "in" ? "sam@example.com" : "agent@example.com", dir === "in" ? "box@example.com" : "sam@example.com", o.text, o.addressIds[0], o.writtenBy ?? null, o.threadId, o.at, o.at,
        );
        for (const a of o.addressIds) sql.exec("INSERT INTO message_mailbox (message_id, address_id, created_at) VALUES (?, ?, ?)", id, a, o.at);
        refreshThreadSummary(sql, [o.threadId]);
      });
    });

  it("hides a reply written from a personal mailbox from a reader who only has the shared inbox", async () => {
    const t = await tenant("sumr-priv");
    const shared = await inbox(t.workspaceId, t.appA, "info@sumr-priv.test");
    const m = await memberOf(t.workspaceId, "sumr-priv-m@example.com", "member");
    const r = await memberOf(t.workspaceId, "sumr-priv-r@example.com", "member");
    const personal = await createPersonalAddress(env, { workspaceId: t.workspaceId, appId: t.appA, email: "m@sumr-priv.test", ownerUserId: m.userId, displayName: "M" });
    await createAddressGrant(env, { workspaceId: t.workspaceId, addressId: shared, memberId: r.memberId });
    await deliverInbound(t.workspaceId, { appId: t.appA, addressId: shared, to: "info@sumr-priv.test", from: "sam@example.com", subject: "Order", messageId: "sp1@x", text: "Where is it?", receivedAt: 1000 });
    const threadId = (await listThreads(env, t.owner, { tab: "all" })).rows[0].threadId;
    await seed(t.workspaceId, { threadId, appId: t.appA, addressIds: [personal], at: 2000, text: "Private note to Sam", direction: "out", writtenBy: m.userId });

    const [seen] = (await listThreads(env, r.actor, { tab: "all" })).rows;
    expect(seen).toMatchObject({ threadId, lastAt: 1000, messageCount: 1 });
    expect(seen.snippet).not.toContain("Private");
    const [admin] = (await listThreads(env, t.owner, { tab: "all" })).rows;
    expect(admin.snippet).toContain("Private");
  });

  it("lists a conversation held by two readable mailboxes once, across pages", async () => {
    const t = await tenant("sumr-page");
    const a = await inbox(t.workspaceId, t.appA, "a@sumr-page.test");
    const b = await inbox(t.workspaceId, t.appA, "b@sumr-page.test");
    const total = PAGE_SIZE + 5;
    const ids = Array.from({ length: total }, () => newId("thr"));
    for (let i = 0; i < total; i++) await seed(t.workspaceId, { threadId: ids[i], appId: t.appA, addressIds: i % 2 ? [a, b] : [b, a], at: 1000 + i, text: `Mail ${i}` });
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await listThreads(env, t.owner, { tab: "all", cursor });
      seen.push(...page.rows.map((row) => row.threadId));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toHaveLength(total);
    expect(new Set(seen).size).toBe(total);
    expect(seen).toEqual([...ids].reverse());
  });

  it("shows only conversations with a console reply under the Sent filter", async () => {
    const t = await tenant("sumr-sent");
    const a = await inbox(t.workspaceId, t.appA, "a@sumr-sent.test");
    await seed(t.workspaceId, { threadId: "thr_sentA", appId: t.appA, addressIds: [a], at: 1000, text: "one" });
    await seed(t.workspaceId, { threadId: "thr_sentB", appId: t.appA, addressIds: [a], at: 2000, text: "two" });
    await seed(t.workspaceId, { threadId: "thr_sentB", appId: t.appA, addressIds: [a], at: 3000, text: "answer", direction: "out", writtenBy: t.owner.userId ?? undefined });
    expect((await listThreads(env, t.owner, { tab: "sent" })).rows.map((r) => r.threadId)).toEqual(["thr_sentB"]);
    expect((await listThreads(env, t.owner, { tab: "all" })).rows.map((r) => r.threadId)).toEqual(["thr_sentB", "thr_sentA"]);
  });

  it("lists a conversation once under Unread, from the mailbox that still has unread mail", async () => {
    const t = await tenant("sumr-unread");
    const a = await inbox(t.workspaceId, t.appA, "a@sumr-unread.test");
    const b = await inbox(t.workspaceId, t.appA, "b@sumr-unread.test");
    const threadId = newId("thr");
    await seed(t.workspaceId, { threadId, appId: t.appA, addressIds: [a, b], at: 1000, text: "first" });
    await seed(t.workspaceId, { threadId, appId: t.appA, addressIds: [a], at: 2000, text: "second" });
    await runInDurableObject(clientFor(env, t.workspaceId), (_i, state) => {
      state.storage.sql.exec("INSERT INTO thread_read (thread_id, user_id, read_at) VALUES (?, ?, 1500)", threadId, t.owner.userId);
    });
    const unread = await listThreads(env, t.owner, { tab: "unread" });
    expect(unread.rows.map((r) => r.threadId)).toEqual([threadId]);
    expect(unread.rows[0].snippet).toContain("second");
    expect(unread.unreadCount).toBe(1);
    expect((await listThreads(env, t.owner, { tab: "unread", addressId: b })).rows).toEqual([]);
  });
});
