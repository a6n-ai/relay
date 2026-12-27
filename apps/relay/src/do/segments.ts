import { newId } from "../shared/ids";
import { contactSearch, ensureContact } from "./contacts";
import { keysetBefore, keysetSlice, parseCursor } from "../core/cursor";
import { type ConsentSource, type SegmentView, type MemberView } from "../shared/views";
import type { MemberInput } from "../shared/schemas";
import { PAGE_SIZE } from "../shared/limits";
import { RelayError } from "../shared/errors";


export type SegmentInput = { name: string; consentSource: ConsentSource; consentNote?: string };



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

function listViews(sql: SqlStorage, where: string, bindings: unknown[]): SegmentView[] {
  return sql
    .exec<SegmentView>(
      `SELECT l.id, l.app_id AS appId, l.name, l.consent_source AS consentSource, l.consent_note AS consentNote,
              l.created_at AS createdAt, COUNT(m.id) AS members,
              COUNT(m.consent_at) AS emailMembers, COUNT(m.whatsapp_consent_at) AS whatsappMembers
       FROM segment l LEFT JOIN segment_member m ON m.segment_id = l.id
       ${where} GROUP BY l.id ORDER BY l.created_at DESC, l.id DESC`,
      ...bindings,
    )
    .toArray();
}

export function listSegmentRows(sql: SqlStorage, appId?: string): SegmentView[] {
  return appId === undefined ? listViews(sql, "", []) : listViews(sql, "WHERE l.app_id = ?", [appId]);
}

export const segmentRow = (sql: SqlStorage, id: string): SegmentView | null => listViews(sql, "WHERE l.id = ?", [id])[0] ?? null;

export function createSegmentRow(sql: SqlStorage, appId: string, input: SegmentInput): SegmentView {
  const id = newId("ctl");
  const now = Date.now();
  sql.exec(
    "INSERT INTO segment (id, app_id, name, consent_source, consent_note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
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

export function updateSegmentRow(sql: SqlStorage, id: string, patch: Partial<SegmentInput>): SegmentView | null {
  const current = listViews(sql, "WHERE l.id = ?", [id])[0];
  if (!current) return null;
  sql.exec(
    "UPDATE segment SET name = ?, consent_source = ?, consent_note = ?, updated_at = ? WHERE id = ?",
    patch.name ?? current.name,
    patch.consentSource ?? current.consentSource,
    patch.consentNote !== undefined ? patch.consentNote || null : current.consentNote,
    Date.now(),
    id,
  );
  return listViews(sql, "WHERE l.id = ?", [id])[0];
}

// A scheduled, sending or paused campaign still needs its audience, so its segments cannot go.
export function deleteSegmentRow(sql: SqlStorage, id: string): void {
  if (sql.exec("SELECT id FROM segment WHERE id = ?", id).toArray().length === 0) throw new RelayError("not found");
  const busy = sql
    .exec(
      "SELECT c.id FROM campaign c, json_each(c.segment_ids) j WHERE c.status IN ('scheduled', 'sending', 'paused') AND j.value = ? LIMIT 1",
      id,
    )
    .toArray();
  if (busy.length > 0) throw new RelayError("segment in use");
  sql.exec("DELETE FROM segment_member WHERE segment_id = ?", id);
  sql.exec("DELETE FROM segment WHERE id = ?", id);
}

type MemberRow = Omit<MemberView, "state" | "optedOut">;

const MEMBERS = `SELECT m.id, m.contact_id AS contactId, c.email, c.phone, c.first_name AS firstName, c.last_name AS lastName, m.source,
                        m.consent_at AS consentAt, m.whatsapp_consent_at AS whatsappConsentAt, m.created_at AS createdAt
                 FROM segment_member m JOIN contact c ON c.id = m.contact_id`;

function memberViews(sql: SqlStorage, rows: MemberRow[], isSuppressed: (email: string) => boolean): MemberView[] {
  const optedOut = optedOutByEmail(sql, rows.flatMap((r) => (r.email ? [r.email] : [])));
  return rows.map((r) => ({
    ...r,
    state: r.email === null ? null : isSuppressed(r.email) ? "suppressed" : "subscribed",
    optedOut: (r.email && optedOut.get(r.email)) || [],
  }));
}

export function listMemberRows(
  sql: SqlStorage,
  segmentId: string,
  isSuppressed: (email: string) => boolean,
  cursor?: string,
  q?: string,
): { rows: MemberView[]; nextCursor: string | null } | null {
  const after = parseCursor(cursor);
  if (sql.exec("SELECT id FROM segment WHERE id = ?", segmentId).toArray().length === 0) return null;
  const keyset = after ? keysetBefore(after, "m.created_at", "m.id") : null;
  const search = q ? contactSearch(q) : null;
  const fetched = sql
    .exec<MemberRow>(
      `${MEMBERS}
       WHERE m.segment_id = ? ${keyset ? `AND ${keyset.sql}` : ""} ${search ? `AND ${search.sql}` : ""}
       ORDER BY m.created_at DESC, m.id DESC LIMIT ?`,
      segmentId,
      ...(keyset?.bindings ?? []),
      ...(search?.bindings ?? []),
      PAGE_SIZE + 1,
    )
    .toArray();
  const { page, nextCursor } = keysetSlice(fetched, PAGE_SIZE);
  return { rows: memberViews(sql, page, isSuppressed), nextCursor };
}

// Keyset on the contact, which a segment holds once, so a resumed export never repeats or skips a person.
export function exportMemberRows(
  sql: SqlStorage,
  segmentId: string,
  isSuppressed: (email: string) => boolean,
  afterContact: string | null,
): { rows: MemberView[]; next: string | null } | null {
  if (sql.exec("SELECT id FROM segment WHERE id = ?", segmentId).toArray().length === 0) return null;
  const fetched = sql
    .exec<MemberRow>(
      `${MEMBERS}
       WHERE m.segment_id = ? AND m.contact_id > ?
       ORDER BY m.contact_id LIMIT ?`,
      segmentId,
      afterContact ?? "",
      EXPORT_PAGE + 1,
    )
    .toArray();
  const page = fetched.slice(0, EXPORT_PAGE);
  return { rows: memberViews(sql, page, isSuppressed), next: fetched.length > EXPORT_PAGE ? page[page.length - 1]!.contactId : null };
}

export type ImportResult = { added: number; existing: number; suppressed: number; conflicts: number };
export const IMPORT_CHUNK = 100;

// Someone already in the segment stays; only what was blank is filled in, such as a phone or a first yes to WhatsApp.
function insertMember(sql: SqlStorage, segmentId: string, appId: string, input: MemberInput, source: "manual" | "import"): "added" | "existing" | "conflicts" {
  const now = Date.now();
  const contactId = ensureContact(sql, input, input, now);
  if (contactId === null) return "conflicts";
  // A yes to email needs an email in hand. Without one, an address known from another segment must not start getting mail.
  const consentAt = input.email ? (input.consentAt ?? now) : null;
  const whatsappConsentAt = input.whatsappConsentAt ?? null;
  const inserted = sql
    .exec(
      `INSERT INTO segment_member (id, segment_id, app_id, contact_id, source, consent_at, whatsapp_consent_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (segment_id, contact_id) DO NOTHING RETURNING id`,
      newId("clm"), segmentId, appId, contactId, source, consentAt, whatsappConsentAt, now,
    )
    .toArray();
  if (inserted.length > 0) return "added";
  sql.exec(
    "UPDATE segment_member SET consent_at = COALESCE(consent_at, ?), whatsapp_consent_at = COALESCE(whatsapp_consent_at, ?) WHERE segment_id = ? AND contact_id = ?",
    consentAt, whatsappConsentAt, segmentId, contactId,
  );
  return "existing";
}

// A blocked address keeps an email-only person out. With a phone they can still join, and every email send checks the block again.
const blocked = (input: MemberInput, isSuppressed: (email: string) => boolean): boolean =>
  input.email !== undefined && input.phone === undefined && isSuppressed(input.email);

const clean = (input: MemberInput): MemberInput => ({ ...input, email: input.email?.trim().toLowerCase() });

export function addMemberRow(sql: SqlStorage, segmentId: string, raw: MemberInput, isSuppressed: (email: string) => boolean): "added" | "existing" {
  const segment = sql.exec<{ app_id: string }>("SELECT app_id FROM segment WHERE id = ?", segmentId).toArray()[0];
  if (!segment) throw new RelayError("not found");
  const input = clean(raw);
  if (blocked(input, isSuppressed)) throw new RelayError("address suppressed");
  const outcome = insertMember(sql, segmentId, segment.app_id, input, "manual");
  if (outcome === "conflicts") throw new RelayError("contact mismatch");
  return outcome;
}

export function importMemberRow(
  sql: SqlStorage,
  segmentId: string,
  appId: string,
  raw: MemberInput,
  isSuppressed: (email: string) => boolean,
): keyof ImportResult {
  const input = clean(raw);
  if (blocked(input, isSuppressed)) return "suppressed";
  return insertMember(sql, segmentId, appId, input, "import");
}

// The app knows when someone last said yes, such as their latest order. A later date counts; an earlier one never takes time away.
export function moveConsentForward(sql: SqlStorage, segmentId: string, rows: MemberInput[]): void {
  for (const { email, consentAt } of rows) {
    if (!email || consentAt === undefined) continue;
    sql.exec(
      "UPDATE segment_member SET consent_at = ? WHERE segment_id = ? AND consent_at < ? AND contact_id = (SELECT id FROM contact WHERE email = ?)",
      consentAt, segmentId, consentAt, email.trim().toLowerCase(),
    );
  }
}

// Takes out everyone the caller did not name. A person counts as named by their email, or by phone when that is all the caller gave.
export function removeOtherMembers(sql: SqlStorage, segmentId: string, keep: MemberInput[]): number {
  const emails = keep.flatMap((m) => (m.email ? [m.email.trim().toLowerCase()] : []));
  const phones = keep.flatMap((m) => (m.phone && !m.email ? [m.phone] : []));
  return sql
    .exec(
      `DELETE FROM segment_member WHERE segment_id = ? AND contact_id NOT IN (
         SELECT id FROM contact WHERE email IN (SELECT value FROM json_each(?)) OR phone IN (SELECT value FROM json_each(?))
       ) RETURNING id`,
      segmentId, JSON.stringify(emails), JSON.stringify(phones),
    )
    .toArray().length;
}

export function removeMemberRow(sql: SqlStorage, segmentId: string, memberId: string): boolean {
  return sql.exec("DELETE FROM segment_member WHERE id = ? AND segment_id = ? RETURNING id", memberId, segmentId).toArray().length > 0;
}
