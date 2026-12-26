import { env, runInDurableObject } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { coreDb } from "../src/db/core/client";
import { whatsappAccount, whatsappNumber } from "../src/db/core/schema";
import { applyMigrations } from "./migrate";

beforeAll(async () => {
  await applyMigrations();
});

const NOW = 1_800_000_000_000;

async function inWorkspace<T>(name: string, run: (sql: SqlStorage) => T): Promise<T> {
  const stub = env.CLIENT.get(env.CLIENT.idFromName(name));
  await stub.ping(name);
  return runInDurableObject(stub, (_instance, state) => run(state.storage.sql));
}

const addContact = (sql: SqlStorage, id: string, account: string, phone: string | null, bsuid: string | null) =>
  sql.exec(
    "INSERT INTO wa_contact (id, account_id, phone, bsuid, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    id, account, phone, bsuid, NOW, NOW,
  );

const addMessage = (sql: SqlStorage, id: string, over: { key?: string; metaId?: string; status?: string } = {}) =>
  sql.exec(
    `INSERT INTO wa_message (id, conversation_id, number_id, app_id, direction, type, payload, status, idempotency_key, meta_message_id, occurred_at, created_at, updated_at)
     VALUES (?, 'wav_1', 'wan_1', 'app_1', 'out', 'text', '{}', ?, ?, ?, ?, ?, ?)`,
    id, over.status ?? "queued", over.key ?? null, over.metaId ?? null, NOW, NOW, NOW,
  );

describe("WhatsApp workspace tables", () => {
  it("needs a phone or a BSUID on every contact", async () => {
    await inWorkspace("wa-contact-check", (sql) => {
      expect(() => addContact(sql, "wac_0", "waa_1", null, null)).toThrow(/CHECK/);
      addContact(sql, "wac_1", "waa_1", "+6581234567", null);
      addContact(sql, "wac_2", "waa_1", null, "SG.1");
    });
  });

  it("keeps each phone and each BSUID once per WhatsApp account", async () => {
    await inWorkspace("wa-contact-unique", (sql) => {
      addContact(sql, "wac_1", "waa_1", "+6581234567", "SG.1");
      expect(() => addContact(sql, "wac_2", "waa_1", "+6581234567", "SG.2")).toThrow(/UNIQUE/);
      expect(() => addContact(sql, "wac_3", "waa_1", "+6589999999", "SG.1")).toThrow(/UNIQUE/);
      addContact(sql, "wac_4", "waa_2", "+6581234567", "SG.9");
    });
  });

  it("keeps one conversation per contact and number", async () => {
    await inWorkspace("wa-conversation-unique", (sql) => {
      const add = (id: string, number: string) =>
        sql.exec(
          "INSERT INTO wa_conversation (id, contact_id, number_id, status, last_message_at, created_at, updated_at) VALUES (?, 'wac_1', ?, 'open', ?, ?, ?)",
          id, number, NOW, NOW, NOW,
        );
      add("wav_1", "wan_1");
      expect(() => add("wav_2", "wan_1")).toThrow(/UNIQUE/);
      add("wav_3", "wan_2");
    });
  });

  it("stores an idempotency key and a Meta message ID once, and any number of messages without them", async () => {
    await inWorkspace("wa-message-unique", (sql) => {
      addMessage(sql, "wam_1", { key: "order-1", metaId: "wamid.1" });
      expect(() => addMessage(sql, "wam_2", { key: "order-1" })).toThrow(/UNIQUE/);
      expect(() => addMessage(sql, "wam_3", { metaId: "wamid.1" })).toThrow(/UNIQUE/);
      addMessage(sql, "wam_4");
      addMessage(sql, "wam_5", { status: "unknown" });
      expect(() => addMessage(sql, "wam_6", { status: "bounced" })).toThrow(/CHECK/);
    });
  });
});

describe("WhatsApp numbers in relay-core", () => {
  it("gives a Meta phone number to one workspace only", async () => {
    const db = coreDb(env);
    const [account] = await db
      .insert(whatsappAccount)
      .values({ workspaceId: "org_1", wabaId: "waba-1", tokenEnc: "v1:x:y" })
      .returning({ id: whatsappAccount.id });
    const number = { accountId: account.id, workspaceId: "org_1", appId: "app_1", phoneNumberId: "1065", phone: "+15550001111" };
    await db.insert(whatsappNumber).values(number);
    await expect(db.insert(whatsappNumber).values({ ...number, workspaceId: "org_2" })).rejects.toThrow();
  });
});
