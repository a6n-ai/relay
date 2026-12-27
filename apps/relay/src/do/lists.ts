import { newId } from "../shared/ids";
import { ensureContact } from "./contacts";
import { keysetBefore, keysetSlice, parseCursor } from "../core/cursor";
import { type ConsentSource, type ListView, type MemberView } from "../shared/views";
import type { MemberInput } from "../shared/schemas";
import { PAGE_SIZE } from "../shared/limits";
import { RelayError } from "../shared/errors";


export type ListInput = { name: string; consentSource: ConsentSource; consentNote?: string };



const EXPORT_PAGE = 1000;

function optedOutByEmail(sql: SqlStorage, emails: string[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (emails.length === 0) return out;
  const rows = sql
    .exec<{ email: string; domains: string }>(
      "SELECT email, json_group_array(domain) AS domains FROM marketing_optout WHERE email IN (SELECT value FROM json_each(?)) GROUP BY email",
      JSON.stringify(emails),
    )
    .toArray();
  for (const r of rows) out.set(r.email, (JSON.parse(r.domains) as string[]).sort());
  return out;
}

function listViews(sql: SqlStorage, where: string, bindings: unknown[]): ListView[] {
  return sql
    .exec<ListView>(
      `SELECT l.id, l.app_id AS appId, l.name, l.consent_source AS consentSource, l.consent_note AS consentNote,
              l.created_at AS createdAt, COUNT(m.id) AS members
       FROM contact_list l LEFT JOIN contact_list_member m ON m.list_id = l.id
       ${where} GROUP BY l.id ORDER BY l.created_at DESC, l.id DESC`,
      ...bindings,
    )
    .toArray();
}

export function listListRows(sql: SqlStorage, appId?: string): ListView[] {
  return appId === undefined ? listViews(sql, "", []) : listViews(sql, "WHERE l.app_id = ?", [appId]);
}

export const listRow = (sql: SqlStorage, id: string): ListView | null => listViews(sql, "WHERE l.id = ?", [id])[0] ?? null;

export function createListRow(sql: SqlStorage, appId: string, input: ListInput): ListView {
  const id = newId("ctl");
  const now = Date.now();
  sql.exec(
    "INSERT INTO contact_list (id, app_id, name, consent_source, consent_note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    id,
    appId,
    input.name,
    input.consentSource,
    input.consentNote || null,
    now,
    now,
  );
  return listViews(sql, "WHERE l.id = ?", [id])[0];
}

export function updateListRow(sql: SqlStorage, id: string, patch: Partial<ListInput>): ListView | null {
  const current = listViews(sql, "WHERE l.id = ?", [id])[0];
  if (!current) return null;
  sql.exec(
    "UPDATE contact_list SET name = ?, consent_source = ?, consent_note = ?, updated_at = ? WHERE id = ?",
    patch.name ?? current.name,
    patch.consentSource ?? current.consentSource,
    patch.consentNote !== undefined ? patch.consentNote || null : current.consentNote,
    Date.now(),
    id,
  );
  return listViews(sql, "WHERE l.id = ?", [id])[0];
}

// A scheduled, sending or paused campaign still needs its audience, so its lists cannot go.
export function deleteListRow(sql: SqlStorage, id: string): void {
  if (sql.exec("SELECT id FROM contact_list WHERE id = ?", id).toArray().length === 0) throw new RelayError("not found");
  const busy = sql
    .exec(
      "SELECT c.id FROM campaign c, json_each(c.list_ids) j WHERE c.status IN ('scheduled', 'sending', 'paused') AND j.value = ? LIMIT 1",
      id,
    )
    .toArray();
  if (busy.length > 0) throw new RelayError("list in use");
  sql.exec("DELETE FROM contact_list_member WHERE list_id = ?", id);
  sql.exec("DELETE FROM contact_list WHERE id = ?", id);
}

type MemberRow = {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  source: "manual" | "import";
  consentAt: number;
  createdAt: number;
};

export function listMemberRows(
  sql: SqlStorage,
  listId: string,
  isSuppressed: (email: string) => boolean,
  cursor?: string,
): { rows: MemberView[]; nextCursor: string | null } | null {
  const after = parseCursor(cursor);
  if (sql.exec("SELECT id FROM contact_list WHERE id = ?", listId).toArray().length === 0) return null;
  const keyset = after ? keysetBefore(after, "m.created_at", "m.id") : null;
  const fetched = sql
    .exec<MemberRow>(
      `SELECT m.id, c.email, c.first_name AS firstName, c.last_name AS lastName, m.source,
              m.consent_at AS consentAt, m.created_at AS createdAt
       FROM contact_list_member m JOIN contact c ON c.id = m.contact_id
       WHERE m.list_id = ? ${keyset ? `AND ${keyset.sql}` : ""}
       ORDER BY m.created_at DESC, m.id DESC LIMIT ?`,
      listId,
      ...(keyset?.bindings ?? []),
      PAGE_SIZE + 1,
    )
    .toArray();
  const { page, nextCursor } = keysetSlice(fetched, PAGE_SIZE);
  const optedOut = optedOutByEmail(sql, page.map((r) => r.email));
  const rows: MemberView[] = page.map((r) => ({
    id: r.id,
    email: r.email,
    firstName: r.firstName,
    lastName: r.lastName,
    source: r.source,
    consentAt: r.consentAt,
    state: isSuppressed(r.email) ? "suppressed" : "subscribed",
    optedOut: optedOut.get(r.email) ?? [],
    createdAt: r.createdAt,
  }));
  return { rows, nextCursor };
}

// Keyset on the contact, which a list holds once, so a resumed export never repeats or skips a person.
export function exportMemberRows(
  sql: SqlStorage,
  listId: string,
  isSuppressed: (email: string) => boolean,
  afterContact: string | null,
): { rows: MemberView[]; next: string | null } | null {
  if (sql.exec("SELECT id FROM contact_list WHERE id = ?", listId).toArray().length === 0) return null;
  const fetched = sql
    .exec<MemberRow & { contactId: string }>(
      `SELECT m.id, c.email, c.first_name AS firstName, c.last_name AS lastName, m.source,
              m.consent_at AS consentAt, m.created_at AS createdAt, m.contact_id AS contactId
       FROM contact_list_member m JOIN contact c ON c.id = m.contact_id
       WHERE m.list_id = ? AND m.contact_id > ?
       ORDER BY m.contact_id LIMIT ?`,
      listId,
      afterContact ?? "",
      EXPORT_PAGE + 1,
    )
    .toArray();
  const page = fetched.slice(0, EXPORT_PAGE);
  const optedOut = optedOutByEmail(sql, page.map((r) => r.email));
  const rows: MemberView[] = page.map((r) => ({
    id: r.id,
    email: r.email,
    firstName: r.firstName,
    lastName: r.lastName,
    source: r.source,
    consentAt: r.consentAt,
    state: isSuppressed(r.email) ? "suppressed" : "subscribed",
    optedOut: optedOut.get(r.email) ?? [],
    createdAt: r.createdAt,
  }));
  return { rows, next: fetched.length > EXPORT_PAGE ? page[page.length - 1]!.contactId : null };
}

export function addMemberRow(
  sql: SqlStorage,
  listId: string,
  input: MemberInput,
  isSuppressed: (email: string) => boolean,
): "added" | "existing" {
  const list = sql.exec<{ app_id: string }>("SELECT app_id FROM contact_list WHERE id = ?", listId).toArray()[0];
  if (!list) throw new RelayError("not found");
  const email = input.email.trim().toLowerCase();
  if (isSuppressed(email)) throw new RelayError("address suppressed");
  return insertMember(sql, listId, list.app_id, email, input, "manual");
}

const isMember = (sql: SqlStorage, listId: string, email: string): boolean =>
  sql
    .exec("SELECT m.id FROM contact_list_member m JOIN contact c ON c.id = m.contact_id WHERE m.list_id = ? AND c.email = ?", listId, email)
    .toArray().length > 0;

// Someone already in the list is left as they are, name included.
function insertMember(sql: SqlStorage, listId: string, appId: string, email: string, input: MemberInput, source: "manual" | "import"): "added" | "existing" {
  if (isMember(sql, listId, email)) return "existing";
  const now = Date.now();
  sql.exec(
    "INSERT INTO contact_list_member (id, list_id, app_id, contact_id, source, consent_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    newId("clm"), listId, appId, ensureContact(sql, email, input, now), source, input.consentAt ?? now, now,
  );
  return "added";
}

export type ImportResult = { added: number; existing: number; suppressed: number };
export const IMPORT_CHUNK = 100;

export function importMemberRow(
  sql: SqlStorage,
  listId: string,
  appId: string,
  input: MemberInput,
  isSuppressed: (email: string) => boolean,
): keyof ImportResult {
  const email = input.email.trim().toLowerCase();
  if (isSuppressed(email)) return "suppressed";
  return insertMember(sql, listId, appId, email, input, "import");
}

// Staff only: the name belongs to the contact, so it changes in every list the person is in.
export function updateMemberRow(sql: SqlStorage, listId: string, memberId: string, input: { firstName: string; lastName: string }): boolean {
  return (
    sql
      .exec(
        "UPDATE contact SET first_name = ?, last_name = ?, updated_at = ? WHERE id = (SELECT contact_id FROM contact_list_member WHERE id = ? AND list_id = ?) RETURNING id",
        input.firstName || null,
        input.lastName || null,
        Date.now(),
        memberId,
        listId,
      )
      .toArray().length > 0
  );
}

export function removeMemberRow(sql: SqlStorage, listId: string, memberId: string): boolean {
  return sql.exec("DELETE FROM contact_list_member WHERE id = ? AND list_id = ? RETURNING id", memberId, listId).toArray().length > 0;
}
