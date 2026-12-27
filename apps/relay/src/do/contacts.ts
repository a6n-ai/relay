import { keysetBefore, keysetSlice, parseCursor } from "../core/cursor";
import { RelayError } from "../shared/errors";
import { newId } from "../shared/ids";
import { PAGE_SIZE } from "../shared/limits";
import type { ContactDetailView, ContactListRef, ContactStatus, ContactView } from "../shared/views";
import { cleanSection, cleanTags } from "./campaigns";

export type ContactName = { firstName?: string; lastName?: string };

// One person per workspace, found by email or phone. Blanks are filled and nothing is replaced, so an app's import cannot rename
// another app's customer. A name counts as one thing. Null means the email and phone given don't both fit one person: nothing is saved.
export function ensureContact(sql: SqlStorage, who: { email?: string; phone?: string }, name: ContactName, now: number): string | null {
  const email = who.email ?? null;
  const phone = who.phone ?? null;
  const firstName = name.firstName || null;
  const lastName = name.lastName || null;
  const found = sql
    .exec<{ id: string; email: string | null; phone: string | null; named: number }>(
      "SELECT id, email, phone, (first_name IS NOT NULL OR last_name IS NOT NULL) AS named FROM contact WHERE email = ? OR phone = ?",
      email, phone,
    )
    .toArray();
  if (found.length === 0) {
    const id = newId("con");
    sql.exec(
      "INSERT INTO contact (id, email, phone, first_name, last_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      id, email, phone, firstName, lastName, now, now,
    );
    return id;
  }
  const [c] = found;
  const differs = (given: string | null, saved: string | null) => given !== null && saved !== null && given !== saved;
  if (found.length > 1 || differs(email, c.email) || differs(phone, c.phone)) return null;
  const naming = !c.named && (firstName !== null || lastName !== null);
  if (naming || (email && !c.email) || (phone && !c.phone))
    sql.exec(
      `UPDATE contact SET email = COALESCE(email, ?), phone = COALESCE(phone, ?), updated_at = ?${naming ? ", first_name = ?, last_name = ?" : ""} WHERE id = ?`,
      email, phone, now, ...(naming ? [firstName, lastName] : []), c.id,
    );
  return c.id;
}

// Matches the email, phone or full name of `contact c`.
export function contactSearch(q: string): { sql: string; bindings: string[] } {
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  // Numbers are saved without spaces, so "+65 8123" has to find +6581234567. Text with a letter in it is never a number.
  const digits = /^[\d\s().+-]+$/.test(q) ? q.replace(/[\s().-]/g, "") : "";
  return {
    sql: "(c.email LIKE ? ESCAPE '\\' OR (? <> '' AND instr(c.phone, ?) > 0) OR trim(COALESCE(c.first_name, '') || ' ' || COALESCE(c.last_name, '')) LIKE ? ESCAPE '\\')",
    bindings: [like, digits, digits, like],
  };
}

export type ContactQuery = { q?: string; listId?: string; status?: ContactStatus; section?: string; tag?: string; cursor?: string };

// What email this person can get. No campaign reaches someone who joined no list by email, so they are not called subscribed.
const STATUS = `CASE
  WHEN c.email IS NULL THEN NULL
  WHEN EXISTS (SELECT 1 FROM suppression s WHERE s.email = c.email AND (s.stream IS NULL OR s.stream = 'marketing')) THEN 'suppressed'
  WHEN EXISTS (SELECT 1 FROM marketing_optout o WHERE o.email = c.email) THEN 'unsubscribed'
  WHEN EXISTS (SELECT 1 FROM contact_list_member m WHERE m.contact_id = c.id AND m.consent_at IS NOT NULL) THEN 'subscribed'
END`;

type Raw = Omit<ContactView, "tags" | "lists"> & { tags: string; lists: string };

const SELECT = `SELECT c.id, c.email, c.phone, c.first_name AS firstName, c.last_name AS lastName, c.section, c.tags, c.created_at AS createdAt,
  ${STATUS} AS status,
  (SELECT json_group_array(json_object('id', l.id, 'name', l.name, 'appId', l.app_id))
     FROM contact_list_member m JOIN contact_list l ON l.id = m.list_id WHERE m.contact_id = c.id) AS lists
  FROM contact c`;

const view = (r: Raw): ContactView => ({ ...r, tags: JSON.parse(r.tags) as string[], lists: JSON.parse(r.lists) as ContactListRef[] });

export function listContactRows(
  sql: SqlStorage,
  q: ContactQuery,
): { rows: ContactView[]; nextCursor: string | null; labels: { sections: string[]; tags: string[] } } {
  const where: string[] = [];
  const bindings: unknown[] = [];
  const add = (clause: string, ...values: unknown[]) => {
    where.push(clause);
    bindings.push(...values);
  };
  const after = parseCursor(q.cursor);
  if (after) {
    const keyset = keysetBefore(after, "c.created_at", "c.id");
    add(keyset.sql, ...keyset.bindings);
  }
  if (q.q) {
    const search = contactSearch(q.q);
    add(search.sql, ...search.bindings);
  }
  if (q.listId) add("EXISTS (SELECT 1 FROM contact_list_member m WHERE m.contact_id = c.id AND m.list_id = ?)", q.listId);
  if (q.status) add(`(${STATUS}) = ?`, q.status);
  if (q.section) add("c.section = ?", q.section);
  if (q.tag) add("EXISTS (SELECT 1 FROM json_each(c.tags) WHERE value = ?)", q.tag);
  const fetched = sql
    .exec<Raw>(`${SELECT} ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY c.created_at DESC, c.id DESC LIMIT ?`, ...bindings, PAGE_SIZE + 1)
    .toArray();
  const { page, nextCursor } = keysetSlice(fetched, PAGE_SIZE);
  return { rows: page.map(view), nextCursor, labels: contactLabels(sql) };
}

export const contactLabels = (sql: SqlStorage): { sections: string[]; tags: string[] } => ({
  sections: sql.exec<{ section: string }>("SELECT DISTINCT section FROM contact WHERE section IS NOT NULL ORDER BY section").toArray().map((r) => r.section),
  tags: sql.exec<{ value: string }>("SELECT DISTINCT j.value AS value FROM contact c, json_each(c.tags) j ORDER BY j.value").toArray().map((r) => r.value),
});

export function contactDetailRow(sql: SqlStorage, id: string): ContactDetailView | null {
  const raw = sql.exec<Raw>(`${SELECT} WHERE c.id = ?`, id).toArray()[0];
  if (!raw) return null;
  return {
    ...view(raw),
    memberships: sql
      .exec<ContactDetailView["memberships"][number]>(
        `SELECT m.id AS memberId, l.id AS listId, l.name, l.app_id AS appId, l.consent_source AS consentSource, m.consent_at AS consentAt,
                m.whatsapp_consent_at AS whatsappConsentAt
         FROM contact_list_member m JOIN contact_list l ON l.id = m.list_id WHERE m.contact_id = ? ORDER BY l.name, l.id`,
        id,
      )
      .toArray(),
    otherLists: sql
      .exec<ContactDetailView["otherLists"][number]>(
        "SELECT id, name, app_id AS appId FROM contact_list WHERE id NOT IN (SELECT list_id FROM contact_list_member WHERE contact_id = ?) ORDER BY name, id",
        id,
      )
      .toArray(),
    optedOut: sql.exec<{ domain: string }>("SELECT domain FROM marketing_optout WHERE email = ? ORDER BY domain", raw.email).toArray().map((r) => r.domain),
    topics: sql
      .exec<{ name: string; appId: string; subscribed: number }>(
        "SELECT t.name, t.app_id AS appId, c.subscribed FROM topic_choice c JOIN topic t ON t.id = c.topic_id WHERE c.email = ? ORDER BY t.name, t.id",
        raw.email,
      )
      .toArray()
      .map((t) => ({ ...t, subscribed: t.subscribed === 1 })),
    labels: contactLabels(sql),
  };
}

export type ContactInput = {
  email: string | null;
  phone: string | null;
  firstName: string | null;
  lastName: string | null;
  section: string | null;
  tags: string[];
};

function checkFree(sql: SqlStorage, input: ContactInput, except: string): void {
  if (!input.email && !input.phone) throw new RelayError("contact unreachable");
  const taken = sql.exec("SELECT id FROM contact WHERE (email = ? OR phone = ?) AND id <> ? LIMIT 1", input.email, input.phone, except).toArray();
  if (taken.length > 0) throw new RelayError("contact exists");
}

export function createContactRow(sql: SqlStorage, input: ContactInput, now: number): string {
  checkFree(sql, input, "");
  const id = newId("con");
  sql.exec(
    "INSERT INTO contact (id, email, phone, first_name, last_name, section, tags, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id, input.email, input.phone, input.firstName, input.lastName, cleanSection(input.section), JSON.stringify(cleanTags(input.tags)), now, now,
  );
  return id;
}

// An address, once saved, stays: unsubscribes, topic choices and queued mail are all kept by address, so swapping it would leave them behind.
export function updateContactRow(sql: SqlStorage, id: string, input: ContactInput, now: number): void {
  const current = sql.exec<{ email: string | null }>("SELECT email FROM contact WHERE id = ?", id).toArray()[0];
  if (!current) throw new RelayError("not found");
  if (current.email && current.email !== input.email) throw new RelayError("contact email fixed");
  checkFree(sql, input, id);
  sql.exec(
    "UPDATE contact SET email = ?, phone = ?, first_name = ?, last_name = ?, section = ?, tags = ?, updated_at = ? WHERE id = ?",
    input.email, input.phone, input.firstName, input.lastName, cleanSection(input.section), JSON.stringify(cleanTags(input.tags)), now, id,
  );
}
