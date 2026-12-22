import { describe, expect, it } from "vitest";
import { createNotificationsHandler } from "../src";
import { count, setup } from "./harness";

const session = (subject: string, tenant: string | null = "org_a", accountCreatedAt = 0) => ({ subject, tenant, accountCreatedAt });

async function announce(t: ReturnType<typeof setup>, tenant: string, key: string) {
  t.commit((await t.engine.announce({ tenant, event: null, idempotencyKey: key, title: "Holiday", body: "Closed Friday" })).statements);
}

describe("feed", () => {
  it("announcement_hidden_for_older_account: an announcement shows to accounts that existed, not to later ones", async () => {
    const t = setup();
    t.clock.t = 5_000;
    await announce(t, "org_a", "a1");
    expect((await t.engine.feed(session("old", "org_a", 1_000))).items).toHaveLength(1);
    expect((await t.engine.feed(session("old", "org_a", 1_000))).unread).toBe(1);
    expect((await t.engine.feed(session("new", "org_a", 9_000))).items).toHaveLength(0);
  });

  it("tenant_isolation: the same subject in two tenants cannot read, mark or archive the other's rows", async () => {
    const t = setup();
    await announce(t, "org_a", "a1");
    t.commit((await t.engine.notify({ tenant: "org_a", subject: "u1", event: "promo", vars: {}, idempotencyKey: "p1" })).statements);
    const b = session("u1", "org_b");
    expect((await t.engine.feed(b)).items).toHaveLength(0);
    expect(await t.engine.markRead(b)).toBe(0);
    expect(await t.engine.archive(b)).toBe(0);
    expect((await t.engine.feed(session("u1", "org_a"))).unread).toBe(2);
  });

  it("another user cannot touch a personal row by id", async () => {
    const t = setup();
    t.commit((await t.engine.notify({ tenant: "org_a", subject: "u1", event: "order_created", vars: {}, idempotencyKey: "k1" })).statements);
    const id = (await t.engine.feed(session("u1"))).items[0]!.publicId;
    expect(await t.engine.markRead(session("u2"), [id])).toBe(0);
    expect(await t.engine.archive(session("u2"), [id])).toBe(0);
    expect((await t.engine.feed(session("u1"))).unread).toBe(1);
  });

  it("mark_read_and_archive_independent: one user's state on an announcement does not touch another's", async () => {
    const t = setup();
    await announce(t, "org_a", "a1");
    const a = session("a");
    const b = session("b");
    const id = (await t.engine.feed(a)).items[0]!.publicId;
    expect(await t.engine.markRead(a, [id])).toBe(1);
    expect((await t.engine.feed(a)).items[0]).toMatchObject({ readAt: expect.any(Number) });
    expect((await t.engine.feed(a)).unread).toBe(0);
    expect(await t.engine.archive(a, [id])).toBe(1);
    expect((await t.engine.feed(a)).items).toHaveLength(0);
    expect(count(t.db, `SELECT count(*) n FROM inbox_notification_state WHERE subject = 'a' AND read_at IS NOT NULL AND archived_at IS NOT NULL`)).toBe(1);
    expect((await t.engine.feed(b)).unread).toBe(1);
    expect(count(t.db, "SELECT count(*) n FROM inbox_notification")).toBe(1);
  });

  it("marking all read touches only what is unread, and a second call changes nothing", async () => {
    const t = setup();
    await announce(t, "org_a", "a1");
    t.commit((await t.engine.notify({ tenant: "org_a", subject: "u1", event: "order_created", vars: {}, idempotencyKey: "k1" })).statements);
    expect(await t.engine.markRead(session("u1"))).toBe(2);
    expect(await t.engine.markRead(session("u1"))).toBe(0);
  });

  it("pages newest first with a cursor and no repeats", async () => {
    const t = setup();
    for (let i = 0; i < 5; i++) {
      t.clock.t += i === 3 ? 0 : 10;
      t.commit((await t.engine.notify({ tenant: "org_a", subject: "u1", event: "order_created", vars: { what: String(i) }, idempotencyKey: `k${i}` })).statements);
    }
    const first = await t.engine.feed(session("u1"), { limit: 2 });
    const second = await t.engine.feed(session("u1"), { limit: 2, cursor: first.nextCursor });
    const third = await t.engine.feed(session("u1"), { limit: 2, cursor: second.nextCursor });
    const ids = [...first.items, ...second.items, ...third.items].map((i) => i.publicId);
    expect(ids).toHaveLength(5);
    expect(new Set(ids).size).toBe(5);
    expect(third.nextCursor).toBeNull();
    expect(first.items[0]!.title).toContain("4");
  });

  it("an expired announcement is hidden, and prune removes it with its state", async () => {
    const t = setup();
    t.clock.t = 1_000;
    t.commit((await t.engine.announce({ tenant: "org_a", event: null, idempotencyKey: "a1", title: "Sale", body: "b", expiresAt: 2_000 })).statements);
    const id = (await t.engine.feed(session("u1"))).items[0]!.publicId;
    await t.engine.markRead(session("u1"), [id]);
    t.clock.t = 3_000;
    expect((await t.engine.feed(session("u1"))).items).toHaveLength(0);
    expect(await t.engine.prune()).toEqual({ deletedNotifications: 1 });
    expect(count(t.db, "SELECT count(*) n FROM inbox_notification_state")).toBe(0);
  });
});

describe("handler", () => {
  it("handler_auth_and_actions", async () => {
    const t = setup();
    await announce(t, "org_a", "a1");
    let who: ReturnType<typeof session> | null = null;
    const handle = createNotificationsHandler(t.engine, async () => who);
    const call = (method: string, body?: unknown, qs = "") => handle(new Request(`https://x.test/api/notifications${qs}`, { method, body: body === undefined ? undefined : JSON.stringify(body) }));

    expect((await call("GET")).status).toBe(401);
    who = session("u1");
    const page = (await (await call("GET")).json()) as { items: { publicId: string }[]; unread: number; nextCursor: string | null };
    expect(page).toMatchObject({ unread: 1, nextCursor: null });
    expect(await (await call("POST", { publicIds: [page.items[0]!.publicId] })).json()).toEqual({ marked: 1 });
    expect(await (await call("DELETE")).json()).toEqual({ cleared: 1, archived: 1 });
    expect((await call("POST", { publicIds: "nope" })).status).toBe(400);
    expect((await call("PUT")).status).toBe(405);
  });
});
