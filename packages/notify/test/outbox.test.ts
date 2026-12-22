import { describe, expect, it } from "vitest";
import { count, setup } from "./harness";

async function queue(t: ReturnType<typeof setup>, tenantKey = "organization_id") {
  t.db.exec(`INSERT INTO customers (id, organization_id, email) VALUES ('c1', 'org_a', 'a@x.test')`);
  t.commit((await t.engine.notify({ tenant: "org_a", subject: "u1", event: "order_created", vars: {}, idempotencyKey: "k1", emailTo: { id: "c1" } })).statements);
  return t.db.prepare(`SELECT status, attempts, next_attempt_at n, last_error e, ${tenantKey} t FROM relay_outbox`).get() as { status: string; attempts: number; n: number; e: string | null; t: string };
}

const MIN = 60_000;

describe("outbox", () => {
  it("email_relay_down_then_up: fails twice, backs off 1m then 4m, sends on the third, and the cron sweep is enough", async () => {
    const t = setup({ outboxTenantColumn: "organization_id" });
    await queue(t);
    let calls = 0;
    t.control.next = () => (++calls < 3 ? { status: "failed" } : { status: "sent", messageId: "m1" });

    expect(await t.engine.flushOutbox()).toMatchObject({ claimed: 1, sent: 0, nextDueAt: t.clock.t + MIN });
    expect(await t.engine.flushOutbox()).toMatchObject({ claimed: 0 });
    t.clock.t += MIN;
    expect(await t.engine.flushOutbox()).toMatchObject({ claimed: 1, sent: 0, nextDueAt: t.clock.t + 4 * MIN });
    t.clock.t += 4 * MIN;
    expect(await t.engine.flushOutbox()).toMatchObject({ claimed: 1, sent: 1, nextDueAt: null });
    expect(t.db.prepare("SELECT status, attempts, relay_message_id m, last_error e FROM relay_outbox").get()).toEqual({ status: "sent", attempts: 3, m: "m1", e: null });
    expect(t.sends).toHaveLength(1);
  });

  it("email_retry_after_succeeded_send: a lost status update repeats the send with the same key, and Relay does not send twice", async () => {
    const t = setup();
    await queue(t, "tenant");
    t.db.exec("CREATE TRIGGER fail_update BEFORE UPDATE OF status ON relay_outbox WHEN NEW.status = 'sent' BEGIN SELECT RAISE(ABORT, 'd1 down'); END");
    await t.engine.flushOutbox();
    expect(t.sends).toHaveLength(1);
    expect(t.db.prepare("SELECT status FROM relay_outbox").get()).toEqual({ status: "pending" });

    t.db.exec("DROP TRIGGER fail_update");
    t.clock.t += 121_000;
    expect(await t.engine.flushOutbox()).toMatchObject({ claimed: 1, sent: 1 });
    expect(t.sends).toHaveLength(1);
    expect(t.db.prepare("SELECT status FROM relay_outbox").get()).toEqual({ status: "sent" });
  });

  it("email_permanent_failure_preserves_in_app: six failures end failed, report once, and leave the bell alone", async () => {
    const t = setup();
    await queue(t, "tenant");
    t.control.next = () => ({ status: "failed" });
    for (let i = 0; i < 6; i++) {
      t.clock.t += 300 * MIN;
      await t.engine.flushOutbox();
    }
    expect(t.db.prepare("SELECT status, attempts, last_error e FROM relay_outbox").get()).toEqual({ status: "failed", attempts: 6, e: "Relay could not send it" });
    expect(t.reports.filter((r) => r.kind === "outbox_send_failed")).toHaveLength(1);
    expect(count(t.db, "SELECT count(*) n FROM inbox_notification")).toBe(1);
    t.clock.t += 300 * MIN;
    expect(await t.engine.flushOutbox()).toMatchObject({ claimed: 0 });
  });

  it("a suppressed address ends suppressed, not failed", async () => {
    const t = setup();
    await queue(t, "tenant");
    t.control.next = () => ({ status: "suppressed", messageId: "m" });
    await t.engine.flushOutbox();
    expect(t.db.prepare("SELECT status FROM relay_outbox").get()).toEqual({ status: "suppressed" });
  });

  it("two sweeps at once send a row once", async () => {
    const t = setup();
    await queue(t, "tenant");
    const [a, b] = await Promise.all([t.engine.flushOutbox(), t.engine.flushOutbox()]);
    expect(a.claimed + b.claimed).toBe(1);
  });

  it("an announcement mails each person once under their own key", async () => {
    const t = setup();
    t.db.exec("INSERT INTO customers (id, organization_id, email) VALUES ('c1', 'org_a', 'a@x.test'), ('c2', 'org_a', 'b@x.test')");
    for (let i = 0; i < 2; i++) {
      t.commit((await t.engine.announce({ tenant: "org_a", event: "promo", idempotencyKey: "a1", title: "Sale", body: "b", emailRecipients: [{ id: "c1" }, { id: "c2" }] })).statements);
    }
    expect(count(t.db, "SELECT count(*) n FROM relay_outbox")).toBe(2);
    expect(count(t.db, "SELECT count(*) n FROM inbox_notification")).toBe(1);
  });
});
