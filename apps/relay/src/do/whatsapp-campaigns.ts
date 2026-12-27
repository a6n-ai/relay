import { keysetBefore, keysetSlice, parseCursor } from "../core/cursor";
import { buildTemplate, templateRefusal, type TemplateValues } from "../core/whatsapp/templates";
import { type ErrorCode, RelayError } from "../shared/errors";
import { newId } from "../shared/ids";
import { PAGE_SIZE } from "../shared/limits";
import { badTemplateValue } from "../shared/whatsapp-template";
import type { CampaignValue, WhatsAppAudience, WhatsAppCampaignInput, WhatsAppCampaignRow, WhatsAppCampaignView } from "../shared/whatsapp-campaign";
import { blockedAmong, type Db } from "./whatsapp";
import { findTemplate } from "./whatsapp-template";

const DAY_MS = 24 * 60 * 60 * 1000;
export const CAMPAIGN_BATCH = 100;

export type NewWhatsAppCampaign = Omit<WhatsAppCampaignInput, "at" | "mediaId"> & { appId: string; accountId: string; metaMediaId: string | null; at: number; createdBy: string };
type Values = Pick<WhatsAppCampaignInput, "variables" | "header" | "buttons">;
type Stored = Omit<WhatsAppCampaignRow, "segmentIds" | "waiting"> & {
  accountId: string;
  templateLanguage: string;
  valuesJson: string;
  segmentIds: string;
  runSeq: number;
  waiting: number;
  cursor: string | null;
};

const COLUMNS = `id, name, number_id AS numberId, app_id AS appId, account_id AS accountId, status, template_name AS templateName,
  template_language AS templateLanguage, values_json AS valuesJson, preview, segment_ids AS segmentIds, waiting, error, run_seq AS runSeq, cursor,
  scheduled_at AS scheduledAt, started_at AS startedAt, finished_at AS finishedAt`;

const find = (sql: SqlStorage, id: string): Stored | null => sql.exec<Stored>(`SELECT ${COLUMNS} FROM wa_campaign WHERE id = ?`, id).toArray()[0] ?? null;

const rowOf = ({ accountId: _a, templateLanguage: _l, valuesJson: _v, runSeq: _r, cursor: _c, ...r }: Stored): WhatsAppCampaignRow => ({
  ...r,
  segmentIds: JSON.parse(r.segmentIds) as string[],
  waiting: r.waiting === 1,
});

function fill(v: CampaignValue, firstName: string | null): string {
  if (v.from === "text") return v.text;
  // Names come from imports, and Meta refuses line breaks and long gaps.
  const name = (firstName ?? "").replace(/\s+/g, " ").trim();
  return badTemplateValue(name) ? v.fallback : name;
}

const valuesFor = (template: { name: string; language: string }, v: Values, firstName: string | null, hasFile: boolean): TemplateValues => ({
  ...template,
  variables: v.variables.map((x) => fill(x, firstName)),
  buttons: v.buttons.map((x) => fill(x, firstName)),
  // Meta already has the file; the id only says that there is one.
  header: v.header ? { text: fill(v.header, firstName) } : hasFile ? { mediaId: "" } : undefined,
});

function usableTemplate(db: Pick<Db, "select">, accountId: string, t: { name: string; language: string }) {
  const template = findTemplate(db, accountId, t);
  const refusal = templateRefusal(template, { marketing: true }) ?? (template?.category === "AUTHENTICATION" ? "whatsapp_template_mismatch" : null);
  return refusal || !template ? { refusal: refusal ?? ("whatsapp_template_not_found" as ErrorCode) } : { template };
}

// People with a phone number and their own yes to WhatsApp. An email yes never counts.
const PEOPLE = `SELECT DISTINCT c.id AS id, c.phone AS phone, c.first_name AS firstName
  FROM segment_member m JOIN contact c ON c.id = m.contact_id
  WHERE m.app_id = ? AND m.segment_id IN (SELECT value FROM json_each(?)) AND c.phone IS NOT NULL AND m.whatsapp_consent_at IS NOT NULL`;
type Person = { id: string; phone: string; firstName: string | null };

export function whatsappAudience(db: Db, sql: SqlStorage, appId: string, segmentIds: string[], optoutKey: string): WhatsAppAudience {
  const segments = JSON.stringify(segmentIds);
  const { members } = sql
    .exec<{ members: number }>(
      "SELECT COUNT(DISTINCT contact_id) AS members FROM segment_member WHERE app_id = ? AND segment_id IN (SELECT value FROM json_each(?))",
      appId,
      segments,
    )
    .one();
  const phones = sql.exec<Person>(PEOPLE, appId, segments).toArray().map((c) => c.phone);
  const optedOut = blockedAmong(db, optoutKey, phones).size;
  return { members, reachable: phones.length - optedOut, optedOut };
}

export function createWhatsAppCampaign(db: Db, sql: SqlStorage, input: NewWhatsAppCampaign, now: number): { id: string } {
  const { template, refusal } = usableTemplate(db, input.accountId, input.template);
  if (!template) throw new RelayError(refusal);
  const segments = JSON.stringify(input.segmentIds);
  const known = sql
    .exec<{ n: number }>("SELECT COUNT(*) AS n FROM segment WHERE app_id = ? AND id IN (SELECT value FROM json_each(?))", input.appId, segments)
    .one().n;
  if (known !== new Set(input.segmentIds).size) throw new RelayError("not found");
  const { variables, header, buttons } = input;
  // Refuses values that do not match the template before anyone is written to.
  const { text } = buildTemplate(template, valuesFor(input.template, { variables, header, buttons }, null, input.metaMediaId !== null));
  const id = newId("wcm");
  sql.exec(
    `INSERT INTO wa_campaign (id, app_id, account_id, number_id, name, template_name, template_language, values_json, meta_media_id, preview, segment_ids,
       status, run_seq, scheduled_at, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', 1, ?, ?, ?, ?)`,
    id,
    input.appId,
    input.accountId,
    input.numberId,
    input.name,
    input.template.name,
    input.template.language,
    JSON.stringify({ variables, header, buttons }),
    input.metaMediaId,
    text,
    segments,
    input.at,
    input.createdBy,
    now,
    now,
  );
  return { id };
}

// The run could not be created, so nothing was sent.
export const dropWhatsAppCampaign = (sql: SqlStorage, id: string): void => {
  sql.exec("DELETE FROM wa_campaign WHERE id = ? AND status = 'scheduled'", id);
};

export function listWhatsAppCampaigns(
  sql: SqlStorage,
  numberIds: string[],
  cursor?: string,
  appId?: string,
): { rows: (WhatsAppCampaignRow & { createdAt: number })[]; nextCursor: string | null } {
  const after = parseCursor(cursor);
  const keyset = after ? keysetBefore(after) : null;
  const rows = sql
    .exec<Stored & { createdAt: number }>(
      `SELECT ${COLUMNS}, created_at AS createdAt FROM wa_campaign
       WHERE number_id IN (SELECT value FROM json_each(?)) ${appId === undefined ? "" : "AND app_id = ?"} ${keyset ? `AND ${keyset.sql}` : ""}
       ORDER BY created_at DESC, id DESC LIMIT ?`,
      JSON.stringify(numberIds),
      ...(appId === undefined ? [] : [appId]),
      ...(keyset?.bindings ?? []),
      PAGE_SIZE + 1,
    )
    .toArray();
  const { page, nextCursor } = keysetSlice(rows, PAGE_SIZE);
  return { rows: page.map(({ createdAt, ...r }) => ({ ...rowOf(r), createdAt })), nextCursor };
}

export function getWhatsAppCampaign(sql: SqlStorage, id: string): (WhatsAppCampaignView & { failures: { error: string | null; people: number }[] }) | null {
  const row = find(sql, id);
  if (!row) return null;
  const by = new Map(
    sql
      .exec<{ status: string; n: number }>("SELECT status, COUNT(*) AS n FROM wa_message WHERE campaign_id = ? GROUP BY status", id)
      .toArray()
      .map((r) => [r.status, r.n]),
  );
  const n = (...statuses: string[]) => statuses.reduce((sum, s) => sum + (by.get(s) ?? 0), 0);
  const failures = sql
    .exec<{ error: string | null; people: number }>(
      "SELECT error, COUNT(*) AS people FROM wa_message WHERE campaign_id = ? AND status = 'failed' GROUP BY error ORDER BY people DESC LIMIT 10",
      id,
    )
    .toArray();
  return {
    ...rowOf(row),
    counts: {
      people: [...by.values()].reduce((a, b) => a + b, 0),
      waiting: n("queued"),
      // Each later status includes the earlier ones: a read message was sent and delivered.
      sent: n("sent", "delivered", "read"),
      delivered: n("delivered", "read"),
      read: n("read"),
      failed: n("failed"),
      unknown: n("unknown"),
    },
    failures,
  };
}

// False when another run has taken over, or the campaign was paused or cancelled.
export function startWhatsAppRun(sql: SqlStorage, id: string, runSeq: number, now: number): boolean {
  sql.exec(
    "UPDATE wa_campaign SET status = 'sending', started_at = ?, updated_at = ? WHERE id = ? AND run_seq = ? AND status = 'scheduled'",
    now,
    now,
    id,
    runSeq,
  );
  return isLive(sql, id, runSeq);
}

const isLive = (sql: SqlStorage, id: string, runSeq: number): boolean =>
  sql.exec("SELECT 1 FROM wa_campaign WHERE id = ? AND run_seq = ? AND status = 'sending'", id, runSeq).toArray().length > 0;

export function pauseWhatsAppCampaign(sql: SqlStorage, id: string, error: string | null, now: number, runSeq?: number): boolean {
  const changed = sql.exec(
    "UPDATE wa_campaign SET status = 'paused', waiting = 0, error = ?, updated_at = ? WHERE id = ? AND status IN ('scheduled', 'sending') AND run_seq = coalesce(?, run_seq)",
    error,
    now,
    id,
    runSeq ?? null,
  );
  return changed.rowsWritten > 0;
}

/** The new run's number, or null when the campaign is not paused. */
export function resumeWhatsAppCampaign(sql: SqlStorage, id: string, now: number): number | null {
  const [row] = sql
    .exec<{ runSeq: number }>(
      `UPDATE wa_campaign SET status = 'sending', error = NULL, run_seq = run_seq + 1, started_at = coalesce(started_at, ?), updated_at = ?
       WHERE id = ? AND status = 'paused' RETURNING run_seq AS runSeq`,
      now,
      now,
      id,
    )
    .toArray();
  return row?.runSeq ?? null;
}

export function cancelWhatsAppCampaign(sql: SqlStorage, id: string, now: number): boolean {
  const changed = sql.exec(
    "UPDATE wa_campaign SET status = 'cancelled', waiting = 0, error = NULL, finished_at = ?, updated_at = ? WHERE id = ? AND status IN ('scheduled', 'sending', 'paused')",
    now,
    now,
    id,
  );
  if (changed.rowsWritten === 0) return false;
  // One already claimed is on its way to Meta and keeps its own outcome.
  sql.exec(
    "UPDATE wa_message SET status = 'failed', error = 'whatsapp_campaign_cancelled', updated_at = ? WHERE campaign_id = ? AND status = 'queued' AND claimed_until IS NULL",
    now,
    id,
  );
  return true;
}

export type WhatsAppBatch =
  | { state: "stopped" }
  // Meta's daily limit is used up.
  | { state: "limit" }
  | { state: "done" }
  | { state: "more"; numberId: string; conversationIds: string[]; cursor: string };

const usedToday = (sql: SqlStorage, accountId: string, now: number): number =>
  sql
    .exec<{ n: number }>(
      `SELECT COUNT(DISTINCT v.contact_id) AS n FROM wa_message m JOIN wa_conversation v ON v.id = m.conversation_id JOIN wa_contact c ON c.id = v.contact_id
       WHERE m.direction = 'out' AND m.type = 'template' AND m.created_at > ? AND m.status <> 'failed' AND c.account_id = ?`,
      now - DAY_MS,
      accountId,
    )
    .one().n;

// Writes the next messages. The caller queues them, then moves the cursor, so a repeated step finds the same people and queues them again;
// the unique index keeps it to one message each.
export function nextWhatsAppBatch(db: Db, sql: SqlStorage, id: string, runSeq: number, dailyLimit: number, optoutKey: string, now: number): WhatsAppBatch {
  const campaign = isLive(sql, id, runSeq) ? find(sql, id) : null;
  if (!campaign) return { state: "stopped" };
  const { appId, accountId, numberId } = campaign;
  const { template, refusal } = usableTemplate(db, accountId, { name: campaign.templateName, language: campaign.templateLanguage });
  if (!template) {
    pauseWhatsAppCampaign(sql, id, refusal, now, runSeq);
    return { state: "stopped" };
  }
  const people = sql
    .exec<Person>(`${PEOPLE} AND c.id > ? ORDER BY c.id LIMIT ?`, appId, campaign.segmentIds, campaign.cursor ?? "", CAMPAIGN_BATCH)
    .toArray();
  if (people.length === 0) {
    sql.exec("UPDATE wa_campaign SET status = 'sent', waiting = 0, finished_at = ?, updated_at = ? WHERE id = ?", now, now, id);
    return { state: "done" };
  }
  const blocked = blockedAmong(
    db,
    optoutKey,
    people.map((c) => c.phone),
  );
  const values = JSON.parse(campaign.valuesJson) as Values;
  const hasFile = sql.exec("SELECT 1 FROM wa_campaign WHERE id = ? AND meta_media_id IS NOT NULL", id).toArray().length > 0;
  let left = dailyLimit - usedToday(sql, accountId, now);
  let cursor = campaign.cursor ?? "";
  const conversationIds: string[] = [];
  for (const person of people) {
    if (!blocked.has(person.phone)) {
      const prior = sql
        .exec<{ conversationId: string; status: string }>(
          "SELECT conversation_id AS conversationId, status FROM wa_message WHERE campaign_id = ? AND campaign_person = ?",
          id,
          person.id,
        )
        .toArray()[0];
      if (prior) {
        if (prior.status === "queued") conversationIds.push(prior.conversationId);
      } else {
        if (left <= 0) break;
        left -= 1;
        const { text, ...content } = buildTemplate(template, valuesFor({ name: template.name, language: template.language }, values, person.firstName, hasFile));
        conversationIds.push(insertMessage(sql, { id, appId, accountId, numberId, person, text, payload: JSON.stringify({ ...content, text }) }, now));
      }
    }
    cursor = person.id;
  }
  const waiting = cursor === (campaign.cursor ?? "") ? 1 : 0;
  sql.exec("UPDATE wa_campaign SET waiting = ?, updated_at = ? WHERE id = ?", waiting, now, id);
  return waiting ? { state: "limit" } : { state: "more", numberId, conversationIds, cursor };
}

type NewMessage = { id: string; appId: string; accountId: string; numberId: string; person: Person; text: string; payload: string };

function insertMessage(sql: SqlStorage, m: NewMessage, now: number): string {
  sql.exec(
    "INSERT INTO wa_contact (id, account_id, phone, created_at, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
    newId("wac"),
    m.accountId,
    m.person.phone,
    now,
    now,
  );
  // Quiet: the inbox lists the campaign, not each person it went to, until they answer. An existing chat keeps its place.
  sql.exec(
    `INSERT INTO wa_conversation (id, contact_id, number_id, status, quiet, last_message_at, created_at, updated_at)
     SELECT ?, id, ?, 'solved', 1, ?, ?, ? FROM wa_contact WHERE account_id = ? AND phone = ? ON CONFLICT DO NOTHING`,
    newId("wav"),
    m.numberId,
    now,
    now,
    now,
    m.accountId,
    m.person.phone,
  );
  const { conversationId } = sql
    .exec<{ conversationId: string }>(
      "SELECT v.id AS conversationId FROM wa_conversation v JOIN wa_contact c ON c.id = v.contact_id WHERE c.account_id = ? AND c.phone = ? AND v.number_id = ?",
      m.accountId,
      m.person.phone,
      m.numberId,
    )
    .one();
  sql.exec(
    `INSERT INTO wa_message (id, conversation_id, number_id, app_id, direction, type, preview, payload, status, campaign_id, campaign_person, occurred_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'out', 'template', ?, ?, 'queued', ?, ?, ?, ?, ?)`,
    newId("wam"),
    conversationId,
    m.numberId,
    m.appId,
    m.text.slice(0, 200),
    m.payload,
    m.id,
    m.person.id,
    now,
    now,
    now,
  );
  return conversationId;
}

export const moveWhatsAppCursor = (sql: SqlStorage, id: string, runSeq: number, cursor: string): void => {
  sql.exec("UPDATE wa_campaign SET cursor = ? WHERE id = ? AND run_seq = ?", cursor, id, runSeq);
};
