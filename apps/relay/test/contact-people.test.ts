import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { addPastMailContacts, contactMail, pastMailLeft } from "../src/do/mail-people";
import { linkCustomers } from "../src/do/whatsapp-people";
import { applyMigrations } from "./migrate";

beforeAll(async () => {
  await applyMigrations();
});

const inStore = async <T>(name: string, run: (sql: SqlStorage, storage: DurableObjectStorage) => T): Promise<T> => {
  const stub = env.CLIENT.get(env.CLIENT.idFromName(name));
  await stub.ping(name);
  return runInDurableObject(stub, (_instance, state) => run(state.storage.sql, state.storage));
};

type Customer = { phone?: string | null; bsuid?: string | null; name?: string | null };
const addCustomer = (sql: SqlStorage, id: string, c: Customer, at = 1) =>
  sql.exec(
    "INSERT INTO wa_contact (id, account_id, phone, bsuid, profile_name, created_at, updated_at) VALUES (?, 'waa_1', ?, ?, ?, ?, ?)",
    id, c.phone ?? null, c.bsuid ?? null, c.name ?? null, at, at,
  );
const people = (sql: SqlStorage) =>
  sql.exec<{ id: string; email: string | null; phone: string | null; name: string }>(
    "SELECT id, email, phone, trim(COALESCE(first_name, '') || ' ' || COALESCE(last_name, '')) AS name FROM contact ORDER BY rowid",
  ).toArray();
const linkOf = (sql: SqlStorage, id: string) => sql.exec<{ c: string | null }>("SELECT contact_id AS c FROM wa_contact WHERE id = ?", id).one().c;

describe("WhatsApp customers in Audience", () => {
  it("joins the contact with the same phone, fills a blank name, and adds everyone else", async () => {
    const out = await inStore("people-wa-new", (sql) => {
      sql.exec("INSERT INTO contact (id, email, phone, created_at, updated_at) VALUES ('con_ana', 'ana@x.test', '+6591110001', 1, 1)");
      sql.exec("INSERT INTO contact (id, phone, first_name, created_at, updated_at) VALUES ('con_bo', '+6591110002', 'Bo', 1, 1)");
      addCustomer(sql, "wac_1", { phone: "+6591110001", name: "Ana de Cruz" });
      addCustomer(sql, "wac_2", { phone: "+6591110002", name: "Robert" });
      addCustomer(sql, "wac_3", { phone: "+6591110003", name: "Cy" });
      addCustomer(sql, "wac_4", { bsuid: "SG.4", name: "dee" });
      linkCustomers(sql, 5);
      const first = people(sql);
      linkCustomers(sql, 6);
      return { first, again: people(sql), ana: linkOf(sql, "wac_1"), lists: sql.exec("SELECT * FROM contact_list_member").toArray() };
    });
    expect(out.first.map(({ email, phone, name }) => [email, phone, name])).toEqual([
      ["ana@x.test", "+6591110001", "Ana de Cruz"],
      [null, "+6591110002", "Bo"],
      [null, null, "dee"],
      [null, "+6591110003", "Cy"],
    ]);
    expect(out.again).toEqual(out.first);
    expect(out.ana).toBe("con_ana");
    expect(out.lists).toEqual([]);
  });

  it("follows a customer to a new number, but leaves a phone that staff changed", async () => {
    const out = await inStore("people-wa-move", (sql) => {
      addCustomer(sql, "wac_1", { phone: "+6591110001", bsuid: "SG.1" });
      addCustomer(sql, "wac_2", { phone: "+6591110002", bsuid: "SG.2" });
      linkCustomers(sql, 1);
      sql.exec("UPDATE contact SET phone = '+6590000000' WHERE phone = '+6591110002'");
      sql.exec("UPDATE wa_contact SET phone = '+6591119991' WHERE id = 'wac_1'");
      sql.exec("UPDATE wa_contact SET phone = '+6591119992' WHERE id = 'wac_2'");
      linkCustomers(sql, 2);
      return people(sql).map((c) => c.phone);
    });
    expect(out).toEqual(["+6591119991", "+6590000000"]);
  });

  it("gives a reused number to its new owner, without the old owner's WhatsApp yes", async () => {
    const out = await inStore("people-wa-reuse", (sql) => {
      addCustomer(sql, "wac_old", { phone: "+6591110001", bsuid: "SG.1", name: "Old" });
      linkCustomers(sql, 1);
      const old = linkOf(sql, "wac_old") as string;
      sql.exec("INSERT INTO contact_list (id, app_id, name, consent_source, created_at, updated_at) VALUES ('ctl_1', 'app_1', 'News', 'express_optin', 1, 1)");
      sql.exec(
        "INSERT INTO contact_list_member (id, list_id, app_id, contact_id, source, whatsapp_consent_at, created_at) VALUES ('clm_1', 'ctl_1', 'app_1', ?, 'manual', 1, 1)",
        old,
      );
      sql.exec("UPDATE wa_contact SET phone = NULL WHERE id = 'wac_old'");
      addCustomer(sql, "wac_new", { phone: "+6591110001", bsuid: "SG.9", name: "New" }, 2);
      linkCustomers(sql, 2);
      return {
        people: people(sql).map((c) => [c.name, c.phone]),
        same: linkOf(sql, "wac_old") === old,
        yes: sql.exec<{ at: number | null }>("SELECT whatsapp_consent_at AS at FROM contact_list_member").one().at,
      };
    });
    expect(out).toEqual({ people: [["Old", null], ["New", "+6591110001"]], same: true, yes: null });
  });

  it("drops the placeholder when a customer without a phone turns out to be a known contact", async () => {
    const out = await inStore("people-wa-blank", (sql) => {
      sql.exec("INSERT INTO contact (id, phone, created_at, updated_at) VALUES ('con_ana', '+6591110001', 1, 1)");
      addCustomer(sql, "wac_1", { bsuid: "SG.1", name: "Ana" });
      linkCustomers(sql, 1);
      const before = people(sql).length;
      sql.exec("UPDATE wa_contact SET phone = '+6591110001' WHERE id = 'wac_1'");
      linkCustomers(sql, 2);
      return { before, after: people(sql).map((c) => c.id), link: linkOf(sql, "wac_1") };
    });
    expect(out).toEqual({ before: 2, after: ["con_ana"], link: "con_ana" });
  });
});

type Mail = { dir: "in" | "out"; who: string; at: number; name?: string; status?: string; box?: string | null };
const addMail = (sql: SqlStorage, m: Mail) =>
  sql.exec(
    `INSERT INTO message (id, app_id, direction, stream, status, from_email, from_name, to_email, subject, address_id, created_at, updated_at)
     VALUES (?, 'app_1', ?, 'transactional', ?, ?, ?, ?, 'Hi', ?, ?, ?)`,
    `msg_${m.at}`, m.dir, m.status ?? "sent", m.dir === "in" ? m.who : "shop@x.test", m.name ?? null, m.dir === "in" ? "shop@x.test" : m.who, m.box ?? null, m.at, m.at,
  );

describe("mail people in Audience", () => {
  it("reads past mail in steps, once, and leaves out personal, unknown and undelivered mail", async () => {
    const out = await inStore("people-mail-past", (sql, storage) => {
      storage.kv.delete("mail_contacts_below");
      addMail(sql, { dir: "in", who: "Ana@x.test", at: 1, name: "Ana Old", box: "adr_shop" });
      addMail(sql, { dir: "out", who: "bo@x.test", at: 2 });
      addMail(sql, { dir: "out", who: "failed@x.test", at: 3, status: "failed" });
      addMail(sql, { dir: "in", who: "friend@x.test", at: 4, box: "adr_personal_or_gone" });
      addMail(sql, { dir: "in", who: "ana@x.test", at: 5, name: "Ana Cruz", box: "adr_shop" });
      const left = pastMailLeft(storage);
      let steps = 0;
      while (addPastMailContacts(storage, ["adr_shop"], 9, 2)) steps++;
      return { left, steps, done: pastMailLeft(storage), people: people(sql).map((c) => [c.email, c.name]) };
    });
    expect(out).toEqual({ left: true, steps: 2, done: false, people: [["ana@x.test", "Ana Cruz"], ["bo@x.test", ""]] });
  });

  it("fills Audience from the alarm of a workspace that still has past mail", async () => {
    const name = "people-mail-alarm";
    await inStore(name, (sql, storage) => {
      storage.kv.delete("mail_contacts_below");
      addMail(sql, { dir: "out", who: "bo@x.test", at: 1 });
      return storage.setAlarm(Date.now() + 60_000);
    });
    expect(await runDurableObjectAlarm(env.CLIENT.get(env.CLIENT.idFromName(name)))).toBe(true);
    expect(await inStore(name, (sql, storage) => [people(sql).map((c) => c.email), pastMailLeft(storage)])).toEqual([["bo@x.test"], false]);
  });

  it("shows only mail the reader can open", async () => {
    const out = await inStore("people-mail-access", (sql) => {
      addMail(sql, { dir: "in", who: "ana@x.test", at: 1, box: "adr_a" });
      addMail(sql, { dir: "in", who: "ana@x.test", at: 2, box: "adr_b" });
      addMail(sql, { dir: "out", who: "Ana@x.test", at: 3 });
      const at = (access: Parameters<typeof contactMail>[2]) => contactMail(sql, "ana@x.test", access).map((m) => m.at);
      return {
        all: at({ out: true, inbound: "all" }),
        except: at({ out: true, inbound: "all", exceptInbound: ["adr_b"] }),
        some: at({ out: false, inbound: ["adr_a"] }),
        none: at({ out: false, inbound: [] }),
      };
    });
    expect(out).toEqual({ all: [3, 2, 1], except: [3, 1], some: [1], none: [] });
  });
});
