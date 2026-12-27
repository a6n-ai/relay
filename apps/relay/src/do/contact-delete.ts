import { bumpCampaign } from "./campaigns";
import { deleteHistoryRows, HISTORY_BATCH, historyKeys } from "./domain-cleanup";
import { COUNTERPART } from "./mail-people";

// Nothing may be sent to someone while they are being deleted, so this comes first.
export function stopContact(sql: SqlStorage, contact: { id: string; email: string | null }): void {
  sql.exec("DELETE FROM contact_list_member WHERE contact_id = ?", contact.id);
  if (contact.email) sql.exec("DELETE FROM automation_run WHERE email = ?", contact.email);
}

// One batch of the mail with this person, deleted. Mail in someone's personal mailbox is theirs and stays.
export function deleteContactMail(sql: SqlStorage, email: string, personalIds: string[]): { keys: string[]; rawKeys: string[] } | null {
  const rows = sql
    .exec<{ id: string; status: string; campaignId: string | null }>(
      `SELECT m.id, m.status, m.campaign_id AS campaignId FROM message m
       WHERE ${COUNTERPART} = ? AND (m.address_id IS NULL OR m.address_id NOT IN (SELECT value FROM json_each(?))) LIMIT ${HISTORY_BATCH}`,
      email, JSON.stringify(personalIds),
    )
    .toArray();
  if (rows.length === 0) return null;
  // A finished send stays in its campaign's totals. One still waiting never goes out, so it leaves them.
  for (const r of rows) if (r.status === "queued") bumpCampaign(sql, r.campaignId, { queued: -1 });
  const ids = rows.map((r) => r.id);
  const keys = historyKeys(sql, ids);
  deleteHistoryRows(sql, ids);
  return keys;
}

// The chats and then the contact. wa_optout is keyed by a hash of the phone and stays, so STOP still holds if they come back.
export function deleteContactRow(sql: SqlStorage, contactId: string): string[] {
  const chats = "SELECT v.id FROM wa_conversation v JOIN wa_contact w ON w.id = v.contact_id WHERE w.contact_id = ?";
  const messages = `SELECT id FROM wa_message WHERE conversation_id IN (${chats})`;
  const keys = [
    ...sql.exec<{ k: string }>(`SELECT payload_key AS k FROM webhook_delivery WHERE message_id IN (${messages})`, contactId).toArray(),
    // One uploaded file can be in several people's chats.
    ...sql
      .exec<{ k: string }>(
        `SELECT DISTINCT r2_key AS k FROM wa_media WHERE r2_key IS NOT NULL AND message_id IN (${messages})
           AND r2_key NOT IN (SELECT r2_key FROM wa_media WHERE r2_key IS NOT NULL AND message_id NOT IN (${messages}))
           AND r2_key NOT IN (SELECT r2_key FROM wa_upload)`,
        contactId, contactId,
      )
      .toArray(),
  ].map((r) => r.k);
  for (const table of ["webhook_delivery", "wa_message_event", "wa_media"]) sql.exec(`DELETE FROM ${table} WHERE message_id IN (${messages})`, contactId);
  for (const table of ["wa_message", "wa_note", "wa_read"]) sql.exec(`DELETE FROM ${table} WHERE conversation_id IN (${chats})`, contactId);
  sql.exec("DELETE FROM wa_conversation WHERE contact_id IN (SELECT id FROM wa_contact WHERE contact_id = ?)", contactId);
  sql.exec("DELETE FROM wa_contact WHERE contact_id = ?", contactId);
  sql.exec("DELETE FROM contact WHERE id = ?", contactId);
  return keys;
}
