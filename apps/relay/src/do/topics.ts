import { brandDomain } from "../core/campaigns";
import { RelayError } from "../shared/errors";
import { newId } from "../shared/ids";
import type { PreferenceChange, PreferenceView, TopicInput, TopicPatch, TopicView } from "../shared/topics";
import { bumpCampaign } from "./campaigns";

/** How long the success page can take back the last change. */
const UNDO_MS = 3_600_000;
const TOPICS_MAX = 50;

type Row = Omit<TopicView, "defaultOn" | "isPublic"> & { defaultOn: number; isPublic: number };
const COLUMNS = `id, app_id AS appId, name, description, default_on AS defaultOn, is_public AS isPublic, created_at AS createdAt, updated_at AS updatedAt`;
const view = (r: Row): TopicView => ({ ...r, defaultOn: r.defaultOn === 1, isPublic: r.isPublic === 1 });

export function listTopicRows(sql: SqlStorage, appId: string): TopicView[] {
  return sql.exec<Row>(`SELECT ${COLUMNS} FROM topic WHERE app_id = ? ORDER BY name COLLATE NOCASE, id`, appId).toArray().map(view);
}

export function getTopicRow(sql: SqlStorage, id: string): TopicView | null {
  const row = sql.exec<Row>(`SELECT ${COLUMNS} FROM topic WHERE id = ?`, id).toArray()[0];
  return row ? view(row) : null;
}

export function createTopicRow(sql: SqlStorage, appId: string, input: TopicInput, now = Date.now()): TopicView {
  if (listTopicRows(sql, appId).length >= TOPICS_MAX) throw new RelayError("too many topics");
  const id = newId("top");
  sql.exec(
    "INSERT INTO topic (id, app_id, name, description, default_on, is_public, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    id,
    appId,
    input.name,
    input.description,
    input.defaultOn ? 1 : 0,
    input.isPublic ? 1 : 0,
    now,
    now,
  );
  return getTopicRow(sql, id)!;
}

/** The default is not here on purpose: changing it would subscribe or unsubscribe everyone who made no choice. */
export function updateTopicRow(sql: SqlStorage, id: string, patch: TopicPatch, now = Date.now()): TopicView {
  const topic = getTopicRow(sql, id);
  if (!topic) throw new RelayError("topic not found");
  const next = { ...topic, ...patch };
  sql.exec("UPDATE topic SET name = ?, description = ?, is_public = ?, updated_at = ? WHERE id = ?", next.name, next.description, next.isPublic ? 1 : 0, now, id);
  return getTopicRow(sql, id)!;
}

export function deleteTopicRow(sql: SqlStorage, id: string): void {
  const used = sql
    .exec(
      `SELECT 1 FROM campaign WHERE topic_id = ?1 AND status NOT IN ('sent', 'cancelled')
       UNION ALL SELECT 1 FROM automation WHERE topic_id = ?1 LIMIT 1`,
      id,
    )
    .toArray();
  if (used.length > 0) throw new RelayError("topic in use");
  sql.exec("DELETE FROM topic_choice WHERE topic_id = ?", id);
  sql.exec("DELETE FROM topic WHERE id = ?", id);
}

/** A topic of another app is treated as missing. */
export function checkTopic(sql: SqlStorage, appId: string, topicId: string | null | undefined): void {
  if (topicId && getTopicRow(sql, topicId)?.appId !== appId) throw new RelayError("unknown topic");
}

/** Their own choice, or the topic's default when they made none. A deleted topic refuses nobody. */
export function topicRefuses(sql: SqlStorage, email: string, topicId: string): boolean {
  const row = sql
    .exec<{ wanted: number }>(
      "SELECT coalesce(c.subscribed, t.default_on) AS wanted FROM topic t LEFT JOIN topic_choice c ON c.topic_id = t.id AND c.email = ? WHERE t.id = ?",
      email,
      topicId,
    )
    .toArray()[0];
  return row?.wanted === 0;
}

type Message = { email: string; domain: string; appId: string; topicId: string | null; campaignId: string | null; unsubscribedAt: number | null };

function messageOf(sql: SqlStorage, messageId: string): Message | null {
  const row = sql
    .exec<{ email: string | null; fromEmail: string | null; appId: string; topicId: string | null; campaignId: string | null; unsubscribedAt: number | null }>(
      `SELECT to_email AS email, from_email AS fromEmail, app_id AS appId, topic_id AS topicId, campaign_id AS campaignId, unsubscribed_at AS unsubscribedAt
       FROM message WHERE id = ?`,
      messageId,
    )
    .toArray()[0];
  if (!row?.email || !row.fromEmail) return null;
  return { ...row, email: row.email, domain: brandDomain(row.fromEmail) };
}

const stoppedDomain = (sql: SqlStorage, m: Message) => sql.exec("SELECT 1 FROM marketing_optout WHERE email = ? AND domain = ?", m.email, m.domain).toArray().length > 0;
const liftDomain = (sql: SqlStorage, m: Message) => sql.exec("DELETE FROM marketing_optout WHERE email = ? AND domain = ?", m.email, m.domain);

/** "blocked" covers bounces, complaints and blocks by the workspace: the page cannot lift those. */
function stoppedBy(sql: SqlStorage, m: Message): PreferenceView["stopped"] {
  const blocks = sql.exec("SELECT 1 FROM suppression WHERE email = ? AND (stream IS NULL OR stream = 'marketing') LIMIT 1", m.email).toArray();
  if (blocks.length > 0) return "blocked";
  return stoppedDomain(sql, m) ? "person" : null;
}

const stopDomain = (sql: SqlStorage, m: Message, now: number) =>
  sql.exec("INSERT INTO marketing_optout (email, domain, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", m.email, m.domain, now);

/** What the link's page shows: public topics, private ones the person already gets, and the one this email was about. */
export function preferencesOf(sql: SqlStorage, messageId: string, now = Date.now()): PreferenceView | null {
  const m = messageOf(sql, messageId);
  if (!m) return null;
  const choices = new Map(
    sql
      .exec<{ id: string; subscribed: number }>(
        "SELECT c.topic_id AS id, c.subscribed FROM topic_choice c JOIN topic t ON t.id = c.topic_id WHERE c.email = ? AND t.app_id = ?",
        m.email,
        m.appId,
      )
      .toArray()
      .map((c) => [c.id, c.subscribed === 1]),
  );
  const topics = listTopicRows(sql, m.appId)
    .map((t) => ({ id: t.id, name: t.name, description: t.description, isPublic: t.isPublic, subscribed: choices.get(t.id) ?? t.defaultOn }))
    .filter((t) => t.isPublic || t.subscribed || choices.has(t.id) || t.id === m.topicId)
    .sort((a, b) => Number(b.id === m.topicId) - Number(a.id === m.topicId))
    .map(({ isPublic: _, ...t }) => t);
  const stopped = stoppedBy(sql, m);
  const undo = sql.exec("SELECT 1 FROM preference_undo WHERE message_id = ? AND at > ?", messageId, now - UNDO_MS).toArray().length > 0;
  return { appId: m.appId, topics, stopped, canUndo: undo };
}

/** `everything` says what the press did to the stop on the whole sending domain, if anything. */
type Before = { everything: "stopped" | "lifted" | null; choices: { id: string; subscribed: boolean | null }[]; counted: boolean };

/** Call inside a transaction. */
export function savePreferences(sql: SqlStorage, messageId: string, change: PreferenceChange, now = Date.now()): void {
  const m = messageOf(sql, messageId);
  const shown = preferencesOf(sql, messageId, now);
  if (!m || !shown) return;
  const before: Before = { everything: null, choices: [], counted: false };
  if (change === "stop") {
    if (!stoppedDomain(sql, m)) before.everything = "stopped";
    stopDomain(sql, m, now);
  } else if (change === "return") {
    if (stoppedDomain(sql, m)) before.everything = "lifted";
    liftDomain(sql, m);
  } else {
    // Topic choices never lift a stop on everything: a page left open from before the stop could send them.
    const on = new Set(change);
    for (const topic of shown.topics) {
      if (topic.subscribed === on.has(topic.id)) continue;
      const old = sql.exec<{ subscribed: number }>("SELECT subscribed FROM topic_choice WHERE email = ? AND topic_id = ?", m.email, topic.id).toArray()[0];
      before.choices.push({ id: topic.id, subscribed: old ? old.subscribed === 1 : null });
      sql.exec(
        `INSERT INTO topic_choice (email, topic_id, subscribed, source, updated_at) VALUES (?, ?, ?, 'page', ?)
         ON CONFLICT (email, topic_id) DO UPDATE SET subscribed = excluded.subscribed, source = excluded.source, updated_at = excluded.updated_at`,
        m.email,
        topic.id,
        on.has(topic.id) ? 1 : 0,
        now,
      );
    }
  }
  // The campaign's count covers a person once, whichever way they left what it was about.
  const left = change === "stop" || (Array.isArray(change) && before.choices.some((c) => c.id === m.topicId) && !change.includes(m.topicId!));
  if (left && m.unsubscribedAt === null) {
    before.counted = true;
    sql.exec("UPDATE message SET unsubscribed_at = ? WHERE id = ?", now, messageId);
    bumpCampaign(sql, m.campaignId, { unsubscribed: 1 });
  }
  // A repeated press changes nothing, so it must not replace what Undo would put back.
  if (before.everything === null && before.choices.length === 0) return;
  sql.exec(
    "INSERT INTO preference_undo (message_id, at, before) VALUES (?, ?, ?) ON CONFLICT (message_id) DO UPDATE SET at = excluded.at, before = excluded.before",
    messageId,
    now,
    JSON.stringify(before),
  );
}

/** Puts back exactly what the last press changed, so an unsubscribe from before it stays. Call inside a transaction. */
export function undoPreferences(sql: SqlStorage, messageId: string, now = Date.now()): boolean {
  const m = messageOf(sql, messageId);
  const row = sql.exec<{ before: string }>("SELECT before FROM preference_undo WHERE message_id = ? AND at > ?", messageId, now - UNDO_MS).toArray()[0];
  if (!m || !row) return false;
  const before = JSON.parse(row.before) as Before;
  if (before.everything === "stopped") liftDomain(sql, m);
  if (before.everything === "lifted") stopDomain(sql, m, now);
  for (const c of before.choices) {
    if (c.subscribed === null) sql.exec("DELETE FROM topic_choice WHERE email = ? AND topic_id = ?", m.email, c.id);
    else sql.exec("UPDATE topic_choice SET subscribed = ?, updated_at = ? WHERE email = ? AND topic_id = ?", c.subscribed ? 1 : 0, now, m.email, c.id);
  }
  if (before.counted) {
    sql.exec("UPDATE message SET unsubscribed_at = NULL WHERE id = ?", messageId);
    bumpCampaign(sql, m.campaignId, { unsubscribed: -1 });
  }
  sql.exec("DELETE FROM preference_undo WHERE message_id = ?", messageId);
  return true;
}
