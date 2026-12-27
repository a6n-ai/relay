import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { requireActor } from "../src/console/actor";
import { sesEventJobFrom } from "../src/core/ses-events";
import { clientFor } from "../src/do/client";
import { listBounces } from "../src/services/inbox";
import { DIAGNOSTIC_MAX, parseBounce } from "../src/shared/bounces";
import { newId } from "../src/shared/ids";
import { PAGE_SIZE } from "../src/shared/limits";
import { addMember, cookieFor, createWorkspace, headersFor, ORIGIN, setActive } from "./console-helpers";
import { applyMigrations } from "./migrate";

const DAY = 86_400_000;

beforeAll(async () => {
  await applyMigrations();
  await SELF.fetch(`${ORIGIN}/sign-in`);
}, 120_000);

type Sent = { id: string; from: string; to?: string; sentAt?: number; bounce?: object | null; writtenBy?: string };

async function workspaceWith(name: string, mail: Sent[]) {
  const cookie = await cookieFor(`${name}@example.com`, "user");
  const workspaceId = await createWorkspace(cookie, name);
  await setActive(cookie, workspaceId);
  const stub = clientFor(env, workspaceId);
  await stub.listBounces(workspaceId, {}, { out: true, inbound: [] });
  await runInDurableObject(stub as never, (_: unknown, state: DurableObjectState) => {
    for (const m of mail) {
      const at = m.sentAt ?? Date.now() - DAY;
      state.storage.sql.exec(
        "INSERT INTO message (id, app_id, direction, stream, status, from_email, to_email, created_at, updated_at, sent_at, written_by) VALUES (?, 'app_1', 'out', 'transactional', 'sent', ?, ?, ?, ?, ?, ?)",
        m.id, m.from, m.to ?? "guest@x.test", at, at, at, m.writtenBy ?? null,
      );
      if (m.bounce === undefined) continue;
      state.storage.sql.exec(
        "INSERT INTO message_event (id, message_id, type, sns_message_id, recipient, detail, occurred_at, created_at) VALUES (?, ?, 'Bounce', ?, ?, ?, ?, ?)",
        newId("mev"), m.id, `sns_${m.id}`, m.to ?? "guest@x.test", m.bounce ? JSON.stringify(m.bounce) : null, at, at,
      );
    }
  });
  return { workspaceId, stub, owner: await requireActor(env, headersFor(cookie)) };
}

describe("bounces", () => {
  it("lists each bounce with its reason, newest first, and rates each domain", async () => {
    const now = Date.now();
    const { owner } = await workspaceWith("bounce-list", [
      { id: "m1", from: "hi@one.test", to: "gone@x.test", sentAt: now - 3 * DAY, bounce: { bounceType: "Permanent", bounceSubType: "NoEmail", diagnostic: "smtp; 550 5.1.1 user unknown" } },
      { id: "m2", from: "Hi@One.test", to: "full@x.test", sentAt: now - DAY, bounce: { bounceType: "Transient", bounceSubType: "MailboxFull" } },
      { id: "m3", from: "hi@one.test" },
      { id: "m4", from: "hi@two.test" },
    ]);
    const all = await listBounces(env, owner, {});
    expect(all.rows.map((r) => [r.toEmail, r.kind, r.reason, r.diagnostic])).toEqual([
      ["full@x.test", "temporary", "The mailbox is full", null],
      ["gone@x.test", "permanent", "The address does not exist", "smtp; 550 5.1.1 user unknown"],
    ]);
    expect(all.domains).toEqual([{ domain: "one.test", sent: 3, bounced: 2 }, { domain: "two.test", sent: 1, bounced: 0 }]);
    expect((await listBounces(env, owner, { domain: "Two.test" })).rows).toEqual([]);
    expect((await listBounces(env, owner, { domain: "one.test" })).rows).toHaveLength(2);
    const found = async (q: string) => (await listBounces(env, owner, { q })).rows.map((r) => r.toEmail);
    expect(await found(" GONE@")).toEqual(["gone@x.test"]);
    expect(await found("hi@one")).toEqual(["full@x.test", "gone@x.test"]);
    expect(await found("g_ne")).toEqual([]);
  });

  it("keeps older mail in the list but out of the 30 day rate", async () => {
    const { owner } = await workspaceWith("bounce-old", [{ id: "o1", from: "hi@old.test", sentAt: Date.now() - 40 * DAY, bounce: { bounceType: "Permanent" } }]);
    const page = await listBounces(env, owner, {});
    expect(page.rows).toHaveLength(1);
    expect(page.domains).toEqual([]);
  });

  it("pages through bounces without repeating or missing one", async () => {
    const at = Date.now() - DAY;
    const mail = Array.from({ length: PAGE_SIZE + 3 }, (_, i): Sent => ({ id: `p${i}`, from: "hi@page.test", sentAt: at - (i % 4), bounce: { bounceType: "Permanent" } }));
    const { owner } = await workspaceWith("bounce-page", mail);
    const first = await listBounces(env, owner, {});
    const second = await listBounces(env, owner, { cursor: first.nextCursor ?? undefined });
    expect([first.rows.length, second.rows.length, second.nextCursor]).toEqual([PAGE_SIZE, 3, null]);
    expect(new Set([...first.rows, ...second.rows].map((r) => r.id)).size).toBe(mail.length);
  });

  it("hides bounces of letters the reader may not see", async () => {
    const { owner, workspaceId } = await workspaceWith("bounce-private", [{ id: "w1", from: "ann@private.test", writtenBy: "usr_ann", bounce: { bounceType: "Permanent" } }]);
    expect((await listBounces(env, owner, {})).rows).toHaveLength(1);
    const member = await requireActor(env, headersFor(await addMember(workspaceId, "bounce-member@example.com", "member")));
    expect(await listBounces(env, member, {})).toMatchObject({ rows: [], domains: [] });
  });

  it("reads bounces through their own index", async () => {
    const { stub } = await workspaceWith("bounce-index", []);
    const plan = await runInDurableObject(stub as never, (_: unknown, state: DurableObjectState) =>
      state.storage.sql.exec("EXPLAIN QUERY PLAN SELECT e.id FROM message_event e JOIN message m ON m.id = e.message_id WHERE e.type = 'Bounce' ORDER BY e.occurred_at DESC, e.id DESC LIMIT 51").toArray(),
    );
    expect(JSON.stringify(plan)).toContain("message_event_bounce");
  });
});

describe("bounce reasons", () => {
  const feed = (bounce: object) =>
    sesEventJobFrom("sns-1", JSON.stringify({ eventType: "Bounce", mail: { messageId: "ses-1", tags: { ws: ["wsp_a"], msg: ["msg_b"] } }, bounce: { timestamp: "2026-11-24T10:00:00.000Z", ...bounce } }));

  it("keeps what the mail provider said, cut to a safe length", () => {
    expect(feed({ bounceType: "Permanent", bounceSubType: "NoEmail", bouncedRecipients: [{ emailAddress: "a@x.test", diagnosticCode: "x".repeat(DIAGNOSTIC_MAX + 9) }] })).toMatchObject({
      bounceSubType: "NoEmail",
      diagnostic: "x".repeat(DIAGNOSTIC_MAX),
    });
  });

  it("still explains bounces saved before reasons were kept", () => {
    expect(parseBounce('{"bounceType":"Permanent"}')).toEqual({ kind: "permanent", reason: "The address cannot receive mail", diagnostic: null });
    expect(parseBounce(null)).toEqual({ kind: "unknown", reason: "No reason given", diagnostic: null });
  });
});
