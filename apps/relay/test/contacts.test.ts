import { env, runInDurableObject } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { recipientQuery } from "../src/do/campaigns";
import { type ContactInput, updateContactRow } from "../src/do/contacts";
import { setCustomerLabelRow } from "../src/do/customers";
import { addMemberRow, createListRow, deleteListRow, importMemberRow, listMemberRows, listRow } from "../src/do/lists";
import { CLIENT_MIGRATIONS, migrate } from "../src/do/migrations";
import { applyMigrations } from "./migrate";
import { undoContacts } from "./undo-contacts";

beforeAll(async () => {
  await applyMigrations();
});

const inStore = <T>(name: string, run: (sql: SqlStorage, storage: DurableObjectStorage) => T) =>
  runInDurableObject(env.CLIENT.get(env.CLIENT.idFromName(name)), (_i, state) => run(state.storage.sql, state.storage));
const open = () => false;
const ALL = ["purchase", "express_optin", "event_signup", "import_other"];
const recipients = (sql: SqlStorage, appId: string, lists: string[]) =>
  sql.exec<{ email: string; firstName: string | null; lastName: string | null }>(recipientQuery(), appId, JSON.stringify(lists), JSON.stringify(ALL), 0).toArray();
const contacts = (sql: SqlStorage) =>
  sql
    .exec<{ id: string; email: string; first: string | null; last: string | null; section: string | null; tags: string }>(
      "SELECT id, email, first_name AS first, last_name AS last, section, tags FROM contact ORDER BY email",
    )
    .toArray();

describe("moving old lists to contacts", () => {
  // The version just before contacts. Written out, so a migration added later cannot shift it.
  const BEFORE = 19;

  it("keeps every member and makes one contact per person", async () => {
    const out = await inStore("contacts-move", (sql, storage) => {
      undoContacts(sql);
      for (const [id, app] of [["ctl_a", "app_1"], ["ctl_b", "app_1"], ["ctl_c", "app_2"]])
        sql.exec("INSERT INTO contact_list (id, app_id, name, consent_source, created_at, updated_at) VALUES (?, ?, ?, 'express_optin', 1, 1)", id, app, id);
      const add = (id: string, list: string, app: string, email: string, first: string | null, last: string | null, source: string, consent: number, at: number) =>
        sql.exec(
          "INSERT INTO contact_list_member (id, list_id, app_id, email, first_name, last_name, source, consent_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
          id, list, app, email, first, last, source, consent, at,
        );
      add("clm_1", "ctl_a", "app_1", "ana@x.test", "Ana", "Old", "manual", 11, 100);
      add("clm_2", "ctl_b", "app_1", "ana@x.test", "Ana", "New", "import", 22, 200);
      add("clm_3", "ctl_c", "app_2", "ana@x.test", null, null, "import", 33, 300);
      add("clm_4", "ctl_a", "app_1", "bo@x.test", null, null, "import", 44, 400);
      sql.exec("INSERT INTO customer_label (email, section, tags, updated_at) VALUES ('ana@x.test', 'VIP', '[\"lunch\"]', 5), ('cy@x.test', NULL, '[\"new\"]', 6)");
      sql.exec("INSERT INTO marketing_optout (email, domain, created_at) VALUES ('bo@x.test', 'shop.test', 1)");
      const wasSent = sql.exec<{ email: string }>("SELECT DISTINCT email FROM contact_list_member WHERE app_id = 'app_1' ORDER BY email").toArray();
      storage.kv.put("schema_version", BEFORE);
      const version = migrate(storage);
      return {
        version,
        wasSent,
        contacts: contacts(sql),
        members: sql
          .exec("SELECT m.id, m.list_id AS list, m.app_id AS app, c.email, m.source, m.consent_at AS consent, m.whatsapp_consent_at AS wa, m.created_at AS at FROM contact_list_member m JOIN contact c ON c.id = m.contact_id ORDER BY m.id")
          .toArray(),
        now: recipients(sql, "app_1", ["ctl_a", "ctl_b"]),
        bo: listMemberRows(sql, "ctl_a", open)!.rows.find((r) => r.email === "bo@x.test")!.optedOut,
        left: sql.exec("SELECT name FROM sqlite_master WHERE name IN ('customer_label', 'contact_list_member_next')").toArray(),
      };
    });
    expect(out.version).toBe(CLIENT_MIGRATIONS.length);
    expect(out.contacts.map(({ id: _id, ...c }) => c)).toEqual([
      { email: "ana@x.test", first: "Ana", last: "New", section: "VIP", tags: '["lunch"]' },
      { email: "bo@x.test", first: null, last: null, section: null, tags: "[]" },
      { email: "cy@x.test", first: null, last: null, section: null, tags: '["new"]' },
    ]);
    for (const c of out.contacts) expect(c.id).toMatch(/^con_[0-9A-Za-z_-]{12}$/);
    expect(out.members).toEqual([
      { id: "clm_1", list: "ctl_a", app: "app_1", email: "ana@x.test", source: "manual", consent: 11, wa: null, at: 100 },
      { id: "clm_2", list: "ctl_b", app: "app_1", email: "ana@x.test", source: "import", consent: 22, wa: null, at: 200 },
      { id: "clm_3", list: "ctl_c", app: "app_2", email: "ana@x.test", source: "import", consent: 33, wa: null, at: 300 },
      { id: "clm_4", list: "ctl_a", app: "app_1", email: "bo@x.test", source: "import", consent: 44, wa: null, at: 400 },
    ]);
    expect(out.now.map((r) => ({ email: r.email }))).toEqual(out.wasSent);
    expect(out.bo).toEqual(["shop.test"]);
    expect(out.left).toEqual([]);
  });
});

describe("contacts behind lists", () => {
  it("shares one contact between two apps, and an import never renames it", async () => {
    const out = await inStore("contacts-shared", (sql) => {
      const a = createListRow(sql, "app_1", { name: "A", consentSource: "express_optin" });
      const b = createListRow(sql, "app_2", { name: "B", consentSource: "express_optin" });
      addMemberRow(sql, a.id, { email: "Dee@x.test" }, open);
      importMemberRow(sql, b.id, "app_2", { email: "dee@x.test", firstName: "Dee" }, open);
      const c = createListRow(sql, "app_2", { name: "C", consentSource: "express_optin" });
      importMemberRow(sql, c.id, "app_2", { email: "dee@x.test", firstName: "Other", lastName: "Name" }, open);
      return { contacts: contacts(sql), a: listMemberRows(sql, a.id, open)!.rows, both: recipients(sql, "app_2", [b.id, c.id]), other: recipients(sql, "app_1", [b.id]) };
    });
    expect(out.contacts).toHaveLength(1);
    expect(out.a[0]).toMatchObject({ email: "dee@x.test", firstName: "Dee", lastName: null });
    expect(out.both).toEqual([{ email: "dee@x.test", firstName: "Dee", lastName: null }]);
    expect(out.other).toEqual([]);
  });

  it("renames the person in every list when staff edit them, and keeps them when a list is deleted", async () => {
    const out = await inStore("contacts-rename", (sql) => {
      const a = createListRow(sql, "app_1", { name: "A", consentSource: "express_optin" });
      const b = createListRow(sql, "app_1", { name: "B", consentSource: "express_optin" });
      for (const l of [a, b]) addMemberRow(sql, l.id, { email: "eve@x.test", firstName: "Eve" }, open);
      const id = listMemberRows(sql, a.id, open)!.rows[0].contactId;
      updateContactRow(sql, id, { email: "eve@x.test", phone: null, firstName: "Eva", lastName: "Lee", section: null, tags: [] } satisfies ContactInput, 5);
      const inB = listMemberRows(sql, b.id, open)!.rows[0];
      deleteListRow(sql, a.id);
      return { inB, contacts: contacts(sql).length };
    });
    expect(out.inB).toMatchObject({ firstName: "Eva", lastName: "Lee" });
    expect(out.contacts).toBe(1);
  });

  it("never emails someone who joined by phone, even when their address is known", async () => {
    const out = await inStore("contacts-phone", (sql) => {
      const a = createListRow(sql, "app_1", { name: "A", consentSource: "express_optin" });
      const b = createListRow(sql, "app_1", { name: "B", consentSource: "express_optin" });
      addMemberRow(sql, a.id, { email: "fay@x.test", phone: "+6581234567" }, open);
      addMemberRow(sql, b.id, { phone: "+6581234567", whatsappConsentAt: 50 }, open);
      addMemberRow(sql, b.id, { phone: "+6590000000", whatsappConsentAt: 60 }, open);
      const before = recipients(sql, "app_1", [b.id]);
      const count = listRow(sql, b.id)!;
      const again = addMemberRow(sql, b.id, { email: "fay@x.test", consentAt: 70 }, open);
      return { a: recipients(sql, "app_1", [a.id]).length, before, count, again, after: recipients(sql, "app_1", [b.id]).map((r) => r.email), rows: listMemberRows(sql, b.id, open)!.rows };
    });
    expect(out.a).toBe(1);
    expect(out.before).toEqual([]);
    expect(out.count).toMatchObject({ members: 2, emailMembers: 0, whatsappMembers: 2 });
    expect(out.again).toBe("existing");
    expect(out.after).toEqual(["fay@x.test"]);
    expect(out.rows.find((r) => r.email)).toMatchObject({ consentAt: 70, whatsappConsentAt: 50, state: "subscribed" });
    expect(out.rows.find((r) => !r.email)).toMatchObject({ phone: "+6590000000", consentAt: null, state: null });
  });

  it("joins an email and a phone given together, and saves nothing when they belong to different people", async () => {
    const out = await inStore("contacts-join", (sql) => {
      const a = createListRow(sql, "app_1", { name: "A", consentSource: "express_optin" });
      const put = (input: Parameters<typeof importMemberRow>[3]) => importMemberRow(sql, a.id, "app_1", input, open);
      const outcomes = [
        put({ email: "gus@x.test" }),
        put({ email: "gus@x.test", phone: "+6581111111", whatsappConsentAt: 9 }),
        put({ email: "hal@x.test" }),
        // Hal's address with Gus's number, a new number for Gus, and Gus's number with a new address.
        put({ email: "hal@x.test", phone: "+6581111111" }),
        put({ email: "gus@x.test", phone: "+6582222222", whatsappConsentAt: 9 }),
        put({ email: "ivy@x.test", phone: "+6581111111" }),
      ];
      return { outcomes, people: sql.exec("SELECT email, phone FROM contact ORDER BY email").toArray(), wa: listRow(sql, a.id)!.whatsappMembers };
    });
    expect(out.outcomes).toEqual(["added", "existing", "added", "conflicts", "conflicts", "conflicts"]);
    expect(out.people).toEqual([{ email: "gus@x.test", phone: "+6581111111" }, { email: "hal@x.test", phone: null }]);
    expect(out.wa).toBe(1);
  });

  it("keeps a blocked address out unless there is a phone to reach them on", async () => {
    const out = await inStore("contacts-blocked", (sql) => {
      const a = createListRow(sql, "app_1", { name: "A", consentSource: "express_optin" });
      const blocked = () => true;
      return [importMemberRow(sql, a.id, "app_1", { email: "jo@x.test" }, blocked), importMemberRow(sql, a.id, "app_1", { email: "jo@x.test", phone: "+6581234567", whatsappConsentAt: 1 }, blocked)];
    });
    expect(out).toEqual(["suppressed", "added"]);
  });

  it("labels an address as a contact, and clearing the labels keeps the person", async () => {
    const out = await inStore("contacts-label", (sql) => {
      setCustomerLabelRow(sql, "none@x.test", { section: null, tags: [] }, 1);
      setCustomerLabelRow(sql, "gil@x.test", { section: "VIP", tags: ["Lunch"] }, 1);
      const set = contacts(sql).map(({ id: _id, ...c }) => c);
      setCustomerLabelRow(sql, "gil@x.test", { section: null, tags: [] }, 2);
      return { set, cleared: contacts(sql).map(({ id: _id, ...c }) => c) };
    });
    expect(out.set).toEqual([{ email: "gil@x.test", first: null, last: null, section: "VIP", tags: '["lunch"]' }]);
    expect(out.cleared).toEqual([{ email: "gil@x.test", first: null, last: null, section: null, tags: "[]" }]);
  });
});
