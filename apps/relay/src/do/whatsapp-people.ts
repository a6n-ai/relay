import type { ContactChatView } from "../shared/views";
import { newId } from "../shared/ids";
import { splitName } from "../shared/names";
import { contactSearch, ensureContact } from "./contacts";
import { blockedAmong, type Db } from "./whatsapp";

type Row = { id: string; personId: string | null; phone: string | null; linkedPhone: string | null; name: string | null; account: string };

// Matches the partial index wa_contact_unlinked, so a pass with nothing to do reads nothing.
const UNLINKED = "(contact_id IS NULL OR phone IS NOT linked_phone OR (profile_name IS NOT NULL AND name_used = 0))";

// Gives every WhatsApp customer a contact in Audience. Runs after anything that can add, merge or move a customer, in place of
// a call in each of those paths: linked_phone says which number the link was made for, so a change shows by itself.
export function linkCustomers(sql: SqlStorage, now: number): void {
  // Customers who lost their number go first, so the number is free for its new owner.
  const rows = sql
    .exec<Row>(
      `SELECT id, contact_id AS personId, phone, linked_phone AS linkedPhone, profile_name AS name, account_id AS account
       FROM wa_contact WHERE ${UNLINKED} ORDER BY phone IS NOT NULL, created_at, id`,
    )
    .toArray();
  for (const row of rows) {
    const personId = row.phone ? withPhone(sql, row, row.phone, now) : withoutPhone(sql, row, now);
    sql.exec("UPDATE wa_contact SET contact_id = ?, linked_phone = phone, name_used = (profile_name IS NOT NULL) WHERE id = ?", personId, row.id);
    if (row.personId && row.personId !== personId) dropBlank(sql, row.personId);
    const name = splitName(row.name);
    if (name.firstName)
      sql.exec(
        "UPDATE contact SET first_name = ?, last_name = ?, updated_at = ? WHERE id = ? AND first_name IS NULL AND last_name IS NULL",
        name.firstName, name.lastName ?? null, now, personId,
      );
  }
}

function withPhone(sql: SqlStorage, row: Row, phone: string, now: number): string {
  const owner = sql.exec<{ id: string }>("SELECT id FROM contact WHERE phone = ?", phone).toArray()[0];
  if (owner) return owner.id;
  const person = personOf(sql, row);
  if (!person) return ensureContact(sql, { phone }, {}, now) as string;
  // The same person with a new number. One that staff set to something else stays as they left it.
  if (person.phone === null || person.phone === row.linkedPhone) sql.exec("UPDATE contact SET phone = ?, updated_at = ? WHERE id = ?", phone, now, person.id);
  return person.id;
}

function withoutPhone(sql: SqlStorage, row: Row, now: number): string {
  const person = personOf(sql, row);
  if (!person) return blankContact(sql, now);
  // The operator gave the number to someone else. That person never said yes to WhatsApp, so the yes goes with the old number.
  if (row.linkedPhone && person.phone === row.linkedPhone) {
    sql.exec("UPDATE contact SET phone = NULL, updated_at = ? WHERE id = ?", now, person.id);
    sql.exec("UPDATE segment_member SET whatsapp_consent_at = NULL WHERE contact_id = ?", person.id);
  }
  return person.id;
}

const personOf = (sql: SqlStorage, row: Row) =>
  row.personId ? sql.exec<{ id: string; phone: string | null }>("SELECT id, phone FROM contact WHERE id = ?", row.personId).toArray()[0] : undefined;

// A customer who hides their phone still needs a place in Audience.
function blankContact(sql: SqlStorage, now: number): string {
  const id = newId("con");
  sql.exec("INSERT INTO contact (id, created_at, updated_at) VALUES (?, ?, ?)", id, now, now);
  return id;
}

// The placeholder of a customer who turned out to be someone Relay already knows.
function dropBlank(sql: SqlStorage, id: string): void {
  sql.exec(
    `DELETE FROM contact WHERE id = ? AND email IS NULL AND phone IS NULL AND section IS NULL AND tags = '[]'
       AND NOT EXISTS (SELECT 1 FROM segment_member WHERE contact_id = contact.id)
       AND NOT EXISTS (SELECT 1 FROM wa_contact WHERE contact_id = contact.id)`,
    id,
  );
}

/** One contact's chats, on the numbers the reader can open. */
export function contactChats(sql: SqlStorage, contactId: string, numberIds: string[]): Omit<ContactChatView, "phone">[] {
  return sql
    .exec<Omit<ContactChatView, "phone">>(
      `SELECT v.id, v.number_id AS numberId, v.status, v.last_message_at AS lastMessageAt,
              COALESCE((SELECT m.preview FROM wa_message m WHERE m.conversation_id = v.id ORDER BY m.occurred_at DESC, m.rowid DESC LIMIT 1), '') AS preview
       FROM wa_conversation v JOIN wa_contact w ON w.id = v.contact_id
       WHERE w.contact_id = ? AND v.number_id IN (SELECT value FROM json_each(?)) ORDER BY v.last_message_at DESC, v.id`,
      contactId, JSON.stringify(numberIds),
    )
    .toArray();
}

export type ChatPerson = { id: string; name: string | null; phone: string; stopped: boolean };

/** Contacts with a phone number, for starting a chat. Someone who said STOP is shown but marked. */
export function findPeople(db: Pick<Db, "select">, sql: SqlStorage, optoutKey: string, q: string): ChatPerson[] {
  const match = q ? contactSearch(q) : { sql: "1", bindings: [] };
  const rows = sql
    .exec<{ id: string; name: string | null; phone: string }>(
      `SELECT c.id, NULLIF(trim(COALESCE(c.first_name, '') || ' ' || COALESCE(c.last_name, '')), '') AS name, c.phone
       FROM contact c WHERE c.phone IS NOT NULL AND ${match.sql} ORDER BY name IS NULL, name COLLATE NOCASE, c.phone LIMIT 20`,
      ...match.bindings,
    )
    .toArray();
  const stopped = blockedAmong(db, optoutKey, rows.map((r) => r.phone));
  return rows.map((r) => ({ ...r, stopped: stopped.has(r.phone) }));
}
