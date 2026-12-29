import { brandDomain } from "../core/campaigns";
import type { ConsentPolicy } from "../shared/countries";
import { newId } from "../shared/ids";
import { keysetBefore, keysetSlice, parseCursor } from "../core/cursor";
import { getTemplateRow } from "./templates";
import { checkTopic } from "./topics";
import { type CampaignView, type AudiencePreview, type CampaignStats, type SentCampaignView } from "../shared/views";
import { PAGE_SIZE } from "../shared/limits";
import { RelayError } from "../shared/errors";

export type CampaignSummary = Omit<CampaignView, "html" | "text">;
/** `archived` left out lists both, as the API does. */
export type CampaignListFilter = { q?: string; status?: CampaignView["status"]; archived?: boolean };
export type CampaignPatch = Partial<Pick<CampaignView, "name" | "fromEmail" | "subject" | "html" | "text" | "segmentIds" | "audienceKind" | "audienceQuery" | "topicId" | "section" | "tags">>;

const SUMMARY_COLUMNS = `id, app_id AS appId, name, status, from_email AS fromEmail, subject, segment_ids AS segmentIds, audience_kind AS audienceKind, audience_query AS audienceQuery, topic_id AS topicId, section, tags,
  scheduled_at AS scheduledAt, run_seq AS runSeq, started_at AS startedAt, finished_at AS finishedAt, archived_at AS archivedAt, recipients, error,
  created_at AS createdAt, updated_at AS updatedAt`;
// Once scheduled, a campaign shows what goes out.
const VIEW_COLUMNS = `${SUMMARY_COLUMNS}, coalesce(sent_html, html) AS html, coalesce(sent_text, text) AS text`;

type Raw<T> = Omit<T, "segmentIds" | "tags"> & { segmentIds: string; tags: string };

function parse<T extends { segmentIds: string; tags: string }>(r: T): Omit<T, "segmentIds" | "tags"> & { segmentIds: string[]; tags: string[] } {
  return { ...r, segmentIds: JSON.parse(r.segmentIds) as string[], tags: JSON.parse(r.tags) as string[] };
}

// Tags are lower-case and unique so "Offer" and "offer" are one tag; a blank section clears it.
export const cleanTags = (tags: string[]): string[] => [...new Set(tags.map((t) => t.trim().toLowerCase()).filter(Boolean))];
export const cleanSection = (s: string | null): string | null => s?.trim() || null;

// Distinct subscribed emails across the segments. The workspace's consent policy decides which segment sources count and how old a purchase may be.
// Bind these after the app id and segment ids, in this order.
export const consentParams = (policy: ConsentPolicy): [string, number] => [JSON.stringify(policy.sources), policy.purchaseCutoff];

export function recipientQuery(): string {
  return `SELECT DISTINCT c.email AS email, c.first_name AS firstName, c.last_name AS lastName
    FROM segment_member m JOIN segment l ON l.id = m.segment_id JOIN contact c ON c.id = m.contact_id
    WHERE c.email IS NOT NULL AND m.consent_at IS NOT NULL AND m.app_id = ? AND m.segment_id IN (SELECT value FROM json_each(?))
      AND l.consent_source IN (SELECT value FROM json_each(?))
      AND NOT (l.consent_source = 'purchase' AND m.consent_at < ?)
    ORDER BY c.email`;
}

type CampaignCounter =
  | "queued"
  | "sent"
  | "failed"
  | "suppressed"
  | "delivered"
  | "opened"
  | "clicked"
  | "bounced"
  | "complained"
  | "unsubscribed";

// Column names come from the typed union above, so the interpolation is never user input.
// Call inside the caller's transactionSync: the counter moves with the message it counts.
export function bumpCampaign(sql: SqlStorage, campaignId: string | null, delta: Partial<Record<CampaignCounter, number>>): void {
  const entries = Object.entries(delta).filter(([, n]) => n);
  if (!campaignId || entries.length === 0) return;
  sql.exec(
    `UPDATE campaign SET ${entries.map(([col]) => `${col} = ${col} + ?`).join(", ")} WHERE id = ?`,
    ...entries.map(([, n]) => n),
    campaignId,
  );
}


export function statsOf(s: Omit<CampaignStats, "total">): CampaignStats {
  return { ...s, total: s.queued + s.sent + s.failed + s.suppressed };
}

// Reads the counter columns only: the stats path never counts message rows.
export function campaignStatsRow(sql: SqlStorage, id: string): CampaignStats | null {
  const row = sql
    .exec<Omit<CampaignStats, "total">>(
      "SELECT queued, sent, failed, suppressed, delivered, opened, clicked, bounced, complained, unsubscribed FROM campaign WHERE id = ?",
      id,
    )
    .toArray()[0];
  return row ? statsOf(row) : null;
}

// The template's content is copied, so a later template edit never changes a campaign.
export function createCampaignRow(
  sql: SqlStorage,
  appId: string,
  name: string,
  templateId?: string,
  audience?: { audienceKind: "segments" | "hook"; audienceQuery: string | null },
): CampaignView | "missing" {
  const tpl = templateId === undefined ? null : getTemplateRow(sql, templateId);
  if (templateId !== undefined && tpl?.appId !== appId) return "missing";
  const id = newId("cmp");
  const now = Date.now();
  sql.exec(
    "INSERT INTO campaign (id, app_id, name, subject, html, text, template_id, audience_kind, audience_query, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id,
    appId,
    name,
    tpl?.subject ?? "",
    tpl?.html ?? "",
    tpl?.text ?? "",
    tpl?.id ?? null,
    audience?.audienceKind ?? "segments",
    audience?.audienceQuery ?? null,
    now,
    now,
  );
  if (tpl) sql.exec("UPDATE campaign SET content = (SELECT content FROM template WHERE id = ?) WHERE id = ?", tpl.id, id);
  return getCampaignRow(sql, id)!;
}

export function getCampaignRow(sql: SqlStorage, id: string): CampaignView | null {
  const row = sql.exec<Raw<CampaignView>>(`SELECT ${VIEW_COLUMNS} FROM campaign WHERE id = ?`, id).toArray()[0];
  return row ? (parse(row) as CampaignView) : null;
}

export function listCampaignRows(
  sql: SqlStorage,
  cursor?: string,
  appId?: string,
  filter: CampaignListFilter = {},
): { rows: CampaignSummary[]; nextCursor: string | null } {
  const after = parseCursor(cursor);
  const where: string[] = [];
  const bindings: unknown[] = [];
  if (after) {
    const keyset = keysetBefore(after);
    where.push(keyset.sql);
    bindings.push(...keyset.bindings);
  }
  if (appId !== undefined) {
    where.push("app_id = ?");
    bindings.push(appId);
  }
  if (filter.status !== undefined) {
    where.push("status = ?");
    bindings.push(filter.status);
  }
  if (filter.archived !== undefined) where.push(filter.archived ? "archived_at IS NOT NULL" : "archived_at IS NULL");
  if (filter.q) {
    where.push("name LIKE ? ESCAPE '\\'");
    bindings.push(`%${filter.q.replace(/[\\%_]/g, "\\$&")}%`);
  }
  const clause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const fetched = sql
    .exec<Raw<CampaignSummary>>(`SELECT ${SUMMARY_COLUMNS} FROM campaign ${clause} ORDER BY created_at DESC, id DESC LIMIT ?`, ...bindings, PAGE_SIZE + 1)
    .toArray();
  const { page, nextCursor } = keysetSlice(fetched, PAGE_SIZE);
  return { rows: page.map((r) => parse(r) as CampaignSummary), nextCursor };
}

export type SentCampaignRow = Omit<SentCampaignView, "tags"> & { fromEmail: string | null; tags: string };

// What the Mail Sent list shows for each campaign that actually went out to someone; a run with no recipients sent nothing.
export function listSentCampaignRows(sql: SqlStorage, appId?: string): (Omit<SentCampaignRow, "tags"> & { tags: string[] })[] {
  return sql
    .exec<SentCampaignRow>(
      `SELECT id, app_id AS appId, name, subject, from_email AS fromEmail, section, tags, recipients,
              COALESCE(finished_at, started_at, created_at) AS sentAt
       FROM campaign WHERE status = 'sent' AND recipients > 0 ${appId !== undefined ? "AND app_id = ?" : ""}
       ORDER BY sentAt DESC, id DESC LIMIT ?`,
      ...(appId !== undefined ? [appId] : []),
      PAGE_SIZE,
    )
    .toArray()
    .map((r) => ({ ...r, tags: JSON.parse(r.tags) as string[] }));
}

export function updateCampaignRow(sql: SqlStorage, id: string, patch: CampaignPatch): CampaignView {
  const current = getCampaignRow(sql, id);
  if (!current) throw new RelayError("not found");
  // Labels only organise a campaign, so a sent one can still be filed.
  const labelsOnly = Object.keys(patch).every((k) => k === "section" || k === "tags");
  if (current.status !== "draft" && !labelsOnly) throw new RelayError("campaign not editable");
  checkTopic(sql, current.appId, patch.topicId);
  const audienceKind = patch.audienceKind ?? current.audienceKind;
  // A hook audience names no segments, so switching to it clears them.
  const segmentIds = audienceKind === "hook" ? [] : patch.segmentIds ? [...new Set(patch.segmentIds)] : current.segmentIds;
  if (patch.segmentIds && audienceKind === "segments") {
    const owned = sql
      .exec<{ n: number }>("SELECT COUNT(*) AS n FROM segment WHERE app_id = ? AND id IN (SELECT value FROM json_each(?))", current.appId, JSON.stringify(segmentIds))
      .one().n;
    if (owned !== segmentIds.length) throw new RelayError("unknown segment");
  }
  sql.exec(
    "UPDATE campaign SET name = ?, from_email = ?, subject = ?, html = coalesce(?, html), text = coalesce(?, text), segment_ids = ?, audience_kind = ?, audience_query = ?, topic_id = ?, section = ?, tags = ?, updated_at = ? WHERE id = ?",
    patch.name ?? current.name,
    patch.fromEmail !== undefined ? patch.fromEmail : current.fromEmail,
    patch.subject ?? current.subject,
    patch.html ?? null,
    patch.text ?? null,
    JSON.stringify(segmentIds),
    audienceKind,
    patch.audienceQuery !== undefined ? patch.audienceQuery : current.audienceQuery,
    patch.topicId !== undefined ? patch.topicId : current.topicId,
    patch.section !== undefined ? cleanSection(patch.section) : current.section,
    JSON.stringify(patch.tags ? cleanTags(patch.tags) : current.tags),
    Date.now(),
    id,
  );
  // HTML written from outside the editor replaces what the editor held. An open editor then sees the change instead of undoing it.
  const bodyChanged = patch.html !== undefined || patch.text !== undefined;
  if (bodyChanged) sql.exec("UPDATE campaign SET content = NULL, undo = NULL, rev = rev + 1 WHERE id = ?", id);
  else if (patch.subject !== undefined) sql.exec("UPDATE campaign SET rev = rev + 1 WHERE id = ?", id);
  return getCampaignRow(sql, id)!;
}

// Only a campaign that has stopped for good: one still to go out must stay in sight.
export function archiveCampaignRow(sql: SqlStorage, id: string, archived: boolean): void {
  const row = sql.exec<{ status: string }>("SELECT status FROM campaign WHERE id = ?", id).toArray()[0];
  if (!row) throw new RelayError("not found");
  if (row.status !== "sent" && row.status !== "cancelled") throw new RelayError("campaign not editable");
  sql.exec("UPDATE campaign SET archived_at = ? WHERE id = ?", archived ? Date.now() : null, id);
}

export function deleteCampaignRow(sql: SqlStorage, id: string): void {
  const row = sql.exec<{ status: string }>("SELECT status FROM campaign WHERE id = ?", id).toArray()[0];
  if (!row) throw new RelayError("not found");
  if (row.status !== "draft") throw new RelayError("campaign not editable");
  sql.exec("DELETE FROM campaign WHERE id = ?", id);
}

// shortcut: loads every opt-out on the sending domain, join against the audience once a domain has more than a few thousand.
export function previewAudienceRows(
  sql: SqlStorage,
  appId: string,
  segmentIds: string[],
  fromEmail: string | null,
  isSuppressed: (email: string) => boolean,
  policy: ConsentPolicy,
): AudiencePreview {
  const ids = JSON.stringify([...new Set(segmentIds)]);
  const members = sql
    .exec<{ n: number }>(
      "SELECT COUNT(DISTINCT c.id) AS n FROM segment_member m JOIN contact c ON c.id = m.contact_id WHERE c.email IS NOT NULL AND m.consent_at IS NOT NULL AND m.app_id = ? AND m.segment_id IN (SELECT value FROM json_each(?))",
      appId,
      ids,
    )
    .one().n;
  const eligible = sql.exec<{ email: string }>(recipientQuery(), appId, ids, ...consentParams(policy)).toArray();
  // shortcut: one suppression lookup per eligible email; replace with a join if previews of very large segments hit DO CPU limits.
  const optedOut = new Set(
    fromEmail === null
      ? []
      : sql.exec<{ email: string }>("SELECT email FROM marketing_optout WHERE domain = ?", brandDomain(fromEmail)).toArray().map((r) => r.email),
  );
  const suppressed = eligible.filter((r) => isSuppressed(r.email) || optedOut.has(r.email)).length;
  return {
    members,
    suppressed,
    lapsed: members - eligible.length,
    sendable: Math.max(0, eligible.length - suppressed),
  };
}
