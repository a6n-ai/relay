import { splitName } from "../shared/names";
import type { ContactMailView } from "../shared/views";
import type { MessageAccess } from "./console-reads";
import { ensureContact } from "./contacts";

const CURSOR = "mail_contacts_below";
const BATCH = 1000;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}$/;

/** Someone a workspace wrote to, or who wrote in, belongs in Audience. This adds them to no segment. */
export function ensureMailContact(sql: SqlStorage, email: string | null, name: string | null, now: number): void {
  const address = email?.trim().toLowerCase();
  if (address && EMAIL.test(address)) ensureContact(sql, { email: address }, splitName(name), now);
}

/** Mail from before contacts existed still has to be read. */
export function pastMailLeft(storage: DurableObjectStorage): boolean {
  const below = storage.kv.get<number>(CURSOR);
  if (below !== undefined) return below > 0;
  const some = storage.sql.exec("SELECT 1 FROM message LIMIT 1").toArray().length > 0;
  if (!some) storage.kv.put(CURSOR, 0);
  return some;
}

// One small step, newest mail first, so the newest name wins. Mail of a mailbox not in sharedIds stays out: it is personal, or it
// belonged to a person who has since left and nothing says so any more.
export function addPastMailContacts(storage: DurableObjectStorage, sharedIds: string[], now: number, batch = BATCH): boolean {
  return storage.transactionSync(() => {
    const below = storage.kv.get<number>(CURSOR) ?? Number.MAX_SAFE_INTEGER;
    const rows = storage.sql
      .exec<{ at: number; email: string | null; name: string | null; use: number }>(
        `SELECT rowid AS at, CASE direction WHEN 'out' THEN to_email ELSE from_email END AS email,
                CASE direction WHEN 'in' THEN from_name END AS name,
                ((direction = 'in' OR status = 'sent') AND (address_id IS NULL OR address_id IN (SELECT value FROM json_each(?)))) AS use
         FROM message WHERE rowid < ? ORDER BY rowid DESC LIMIT ?`,
        JSON.stringify(sharedIds), below, batch,
      )
      .toArray();
    for (const row of rows) if (row.use) ensureMailContact(storage.sql, row.email, row.name, now);
    const more = rows.length === batch;
    storage.kv.put(CURSOR, more ? rows[rows.length - 1].at : 0);
    return more;
  });
}

type MailRow = Omit<ContactMailView, "kind" | "tags"> & { direction: "in" | "out"; writtenBy: string | null; tags: string | null };
const HISTORY_LIMIT = 100;
/** The other person in `message m`. */
export const COUNTERPART = "lower(CASE m.direction WHEN 'out' THEN m.to_email ELSE m.from_email END)";

// The newest mail with one person, by what the reader can open. Mail that was never delivered is not part of it.
export function contactMail(sql: SqlStorage, email: string, access: MessageAccess): ContactMailView[] {
  const every = access.inbound === "all";
  const ids = JSON.stringify(every ? (access.exceptInbound ?? []) : access.inbound);
  const mailbox = every
    ? "(m.address_id IS NULL OR m.address_id NOT IN (SELECT value FROM json_each(?)))"
    : "(m.address_id IN (SELECT value FROM json_each(?)) OR (m.address_id IS NULL AND m.direction = 'out'))";
  return sql
    .exec<MailRow>(
      `SELECT m.id, m.app_id AS appId, m.direction, m.subject, m.text, COALESCE(m.sent_at, m.created_at) AS at, m.opens, m.clicks,
              m.written_by AS writtenBy, m.thread_id AS threadId, m.campaign_id AS campaignId, c.name AS campaignName, c.section, c.tags
       FROM message m LEFT JOIN campaign c ON c.id = m.campaign_id
       WHERE ${COUNTERPART} = ? AND (m.direction = 'in' OR m.status = 'sent') AND ${mailbox}
         AND (? OR m.direction = 'in')
       ORDER BY at DESC, m.id DESC LIMIT ?`,
      email, ids, access.out ? 1 : 0, HISTORY_LIMIT,
    )
    .toArray()
    .map(({ direction, writtenBy, tags, ...m }) => ({
      ...m,
      kind: m.campaignId ? "campaign" : direction === "in" ? "received" : writtenBy ? "reply" : "app",
      text: m.campaignId ? null : m.text,
      tags: tags ? (JSON.parse(tags) as string[]) : [],
    }));
}
