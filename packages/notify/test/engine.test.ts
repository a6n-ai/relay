import { describe, expect, it } from "vitest";
import { count, setup } from "./harness";

const base = { tenant: "org_a", subject: "u1", event: "order_created" as const, vars: { what: "order 1" }, emailTo: { id: "c1" } };

describe("notify", () => {
  it("notify_plans_in_app_and_email: both rows land in the caller's batch, and the bell is pinged after commit", async () => {
    const t = setup();
    t.db.exec("INSERT INTO customers (id, organization_id, email) VALUES ('c1', 'org_a', 'a@x.test')");
    const plan = await t.engine.notify({ ...base, idempotencyKey: "k1" });
    expect(plan).toMatchObject({ inAppIncluded: true, emailIncluded: true });
    t.commit(plan.statements);
    await plan.afterCommit();
    expect(count(t.db, "SELECT count(*) n FROM inbox_notification")).toBe(1);
    expect(t.db.prepare("SELECT recipient_email e, status s FROM relay_outbox").get()).toEqual({ e: "a@x.test", s: "pending" });
    expect(t.published).toEqual(["org_a/u1"]);
  });

  it("a person with no address queues no email but still gets the bell", async () => {
    const t = setup();
    t.db.exec("INSERT INTO customers (id, organization_id, email) VALUES ('c1', 'org_a', '')");
    t.commit((await t.engine.notify({ ...base, idempotencyKey: "k1" })).statements);
    expect(count(t.db, "SELECT count(*) n FROM relay_outbox")).toBe(0);
    expect(count(t.db, "SELECT count(*) n FROM inbox_notification")).toBe(1);
  });

  it("a recipient in another tenant is never mailed", async () => {
    const t = setup();
    t.db.exec("INSERT INTO customers (id, organization_id, email) VALUES ('c1', 'org_b', 'a@x.test')");
    t.commit((await t.engine.notify({ ...base, idempotencyKey: "k1" })).statements);
    expect(count(t.db, "SELECT count(*) n FROM relay_outbox")).toBe(0);
  });

  it("a retried send with no tenant does not insert twice", async () => {
    const t = setup();
    for (let i = 0; i < 2; i++) t.commit((await t.engine.notify({ ...base, tenant: null, idempotencyKey: "same" })).statements);
    expect(count(t.db, "SELECT count(*) n FROM inbox_notification")).toBe(1);
  });

  it("a false guard writes neither row", async () => {
    const t = setup();
    t.db.exec("INSERT INTO customers (id, organization_id, email) VALUES ('c1', 'org_a', 'a@x.test')");
    const plan = await t.engine.notify({ ...base, idempotencyKey: "k1", guard: { sql: "EXISTS (SELECT 1 FROM customers WHERE id = ?)", params: ["nobody"] } });
    t.commit(plan.statements);
    expect(count(t.db, "SELECT count(*) n FROM inbox_notification") + count(t.db, "SELECT count(*) n FROM relay_outbox")).toBe(0);
  });

  it("preferences and suppression turn channels off", async () => {
    const t = setup();
    t.db.exec("INSERT INTO customers (id, organization_id, email) VALUES ('c1', 'org_a', 'a@x.test')");
    const plan = await t.engine.notify({ ...base, idempotencyKey: "k1", suppressed: ["email"], prefs: [{ channel: "in_app", kind: "transactional", enabled: false }] });
    expect(plan).toMatchObject({ statements: [], inAppIncluded: false, emailIncluded: false });
  });

  it("an email-only app (no in_app channel) still queues email", async () => {
    const t = setup();
    t.db.exec("INSERT INTO customers (id, organization_id, email) VALUES ('c1', 'org_a', 'a@x.test')");
    const plan = await t.engine.notify({ ...base, idempotencyKey: "k1", channels: ["email"] });
    expect(plan).toMatchObject({ inAppIncluded: false, emailIncluded: true });
  });
});

describe("subject from the recipient row", () => {
  const noSubject = { tenant: "org_a", event: "order_created" as const, vars: { what: "order 1" }, emailTo: { id: "c1" } };

  it("the bell row goes to the recipient's user, and the ping finds them after commit", async () => {
    const t = setup();
    t.db.exec("INSERT INTO customers VALUES ('c1', 'org_a', 'a@x.test', 'user_9')");
    const plan = t.engine.plan({ ...noSubject, idempotencyKey: "k1" });
    expect(plan).toMatchObject({ inAppIncluded: true, emailIncluded: true });
    t.commit(plan.statements);
    await plan.afterCommit();
    expect(t.db.prepare("SELECT subject s FROM inbox_notification").get()).toEqual({ s: "user_9" });
    expect(t.published).toEqual(["org_a/user_9"]);
  });

  it("a customer with no login gets email but no bell row", async () => {
    const t = setup();
    t.db.exec("INSERT INTO customers VALUES ('c1', 'org_a', 'a@x.test', NULL)");
    t.commit(t.engine.plan({ ...noSubject, idempotencyKey: "k1" }).statements);
    expect(count(t.db, "SELECT count(*) n FROM inbox_notification")).toBe(0);
    expect(count(t.db, "SELECT count(*) n FROM relay_outbox")).toBe(1);
  });

  it("a false guard writes neither row, and a retry writes once", async () => {
    const t = setup();
    t.db.exec("INSERT INTO customers VALUES ('c1', 'org_a', 'a@x.test', 'user_9')");
    t.commit(t.engine.plan({ ...noSubject, idempotencyKey: "k1", guard: { sql: "0 = 1", params: [] } }).statements);
    expect(count(t.db, "SELECT count(*) n FROM inbox_notification") + count(t.db, "SELECT count(*) n FROM relay_outbox")).toBe(0);
    for (let i = 0; i < 2; i++) t.commit(t.engine.plan({ ...noSubject, idempotencyKey: "k2" }).statements);
    expect(count(t.db, "SELECT count(*) n FROM inbox_notification")).toBe(1);
    expect(count(t.db, "SELECT count(*) n FROM relay_outbox")).toBe(1);
  });

  it("a recipient in another tenant gets nothing", async () => {
    const t = setup();
    t.db.exec("INSERT INTO customers VALUES ('c1', 'org_b', 'a@x.test', 'user_9')");
    t.commit(t.engine.plan({ ...noSubject, idempotencyKey: "k1" }).statements);
    expect(count(t.db, "SELECT count(*) n FROM inbox_notification") + count(t.db, "SELECT count(*) n FROM relay_outbox")).toBe(0);
  });
});

describe("schema", () => {
  it("ci_schema_check: the shipped migrations pass", async () => {
    expect(await setup().engine.checkSchema()).toEqual({ ok: true, errors: [] });
  });

  it("a Gharka-style outbox (organization_id) passes with tenantColumn", async () => {
    expect((await setup({ outboxTenantColumn: "organization_id" }).engine.checkSchema()).ok).toBe(true);
  });

  it("schema_check_failure_fail_open: no inbox table drops the bell, keeps email, and reports once", async () => {
    const t = setup({ migrations: ["0002_outbox.sql"] });
    t.db.exec("INSERT INTO customers (id, organization_id, email) VALUES ('c1', 'org_a', 'a@x.test')");
    const plan = await t.engine.notify({ ...base, idempotencyKey: "k1" });
    expect(plan).toMatchObject({ inAppIncluded: false, emailIncluded: true });
    await t.engine.notify({ ...base, idempotencyKey: "k2" });
    expect(t.reports).toHaveLength(1);
    expect(t.reports[0]).toMatchObject({ kind: "schema_mismatch" });
    expect(JSON.stringify(t.reports[0])).toContain('missing table \\"inbox_notification\\". Copy migration 0001_inbox.sql');
  });

  it("a missing column and an extra NOT NULL column without a default are named exactly", async () => {
    const t = setup();
    t.db.exec("ALTER TABLE inbox_notification DROP COLUMN link");
    t.db.exec("ALTER TABLE inbox_notification_state ADD COLUMN note TEXT NOT NULL DEFAULT ''");
    t.db.exec("CREATE TABLE x (a)");
    const r = await t.engine.checkSchema();
    expect(r.errors).toEqual([`[relay/notify] table "inbox_notification" is missing required column "link". Copy the latest migration from @relay/notify/migrations and run it.`]);
    t.db.exec("DROP TABLE inbox_notification_state");
    t.db.exec("CREATE TABLE inbox_notification_state (notification_id TEXT NOT NULL, subject TEXT NOT NULL, tenant TEXT NOT NULL DEFAULT '', read_at INTEGER, archived_at INTEGER, extra TEXT NOT NULL)");
    expect((await t.engine.checkSchema()).errors.join("\n")).toContain(`has extra NOT NULL column "extra" with no default value`);
  });

  it("the check is looked at again after a migration runs", async () => {
    const t = setup({ migrations: ["0002_outbox.sql"] });
    expect((await t.engine.notify({ ...base, idempotencyKey: "k1" })).inAppIncluded).toBe(false);
    t.db.exec(await import("./harness").then((h) => h.migration("0001_inbox.sql")));
    t.clock.t += 31_000;
    expect((await t.engine.notify({ ...base, idempotencyKey: "k2" })).inAppIncluded).toBe(true);
  });
});
