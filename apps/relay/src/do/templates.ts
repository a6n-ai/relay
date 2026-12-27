import { newId } from "../shared/ids";
import { keysetBefore, keysetSlice, parseCursor } from "../core/cursor";
import { type TemplateView } from "../shared/views";
import { PAGE_SIZE } from "../shared/limits";
import { RelayError } from "../shared/errors";

export type TemplateInput = Partial<Omit<TemplateView, "id" | "appId" | "createdAt" | "updatedAt">> & { name: string };
export type TemplateOverride = Pick<TemplateView, "event" | "locale" | "subject" | "intro" | "enabled">;
export type RenderedTemplate = { subject: string; html: string; text: string; hasUnsubscribe: boolean; replyTo?: string };

const COLUMNS = `id, app_id AS appId, name, event, locale, subject, intro, html, text, enabled,
  created_at AS createdAt, updated_at AS updatedAt`;

type Raw = Omit<TemplateView, "enabled"> & { enabled: number };
const view = (r: Raw): TemplateView => ({ ...r, enabled: r.enabled === 1 });

export function getTemplateRow(sql: SqlStorage, id: string): TemplateView | null {
  const row = sql.exec<Raw>(`SELECT ${COLUMNS} FROM template WHERE id = ?`, id).toArray()[0];
  return row ? view(row) : null;
}

function eventTaken(sql: SqlStorage, appId: string, event: string, locale: string, exceptId: string): boolean {
  return sql.exec("SELECT id FROM template WHERE app_id = ? AND event = ? AND locale = ? AND id != ?", appId, event, locale, exceptId).toArray().length > 0;
}

export function createTemplateRow(sql: SqlStorage, appId: string, input: TemplateInput): TemplateView {
  const locale = input.locale ?? "en";
  if (input.event != null && eventTaken(sql, appId, input.event, locale, "")) throw new RelayError("template event taken");
  const id = newId("tpl");
  const now = Date.now();
  sql.exec(
    `INSERT INTO template (id, app_id, name, event, locale, subject, intro, html, text, enabled, created_at, updated_at, published_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    appId,
    input.name,
    input.event ?? null,
    locale,
    input.subject ?? "",
    input.intro ?? null,
    input.html ?? "",
    input.text ?? "",
    (input.enabled ?? true) ? 1 : 0,
    now,
    now,
    now,
  );
  return getTemplateRow(sql, id)!;
}

export function listTemplateRows(sql: SqlStorage, cursor?: string, appId?: string): { rows: TemplateView[]; nextCursor: string | null } {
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
  const clause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const fetched = sql
    .exec<Raw>(`SELECT ${COLUMNS} FROM template ${clause} ORDER BY created_at DESC, id DESC LIMIT ?`, ...bindings, PAGE_SIZE + 1)
    .toArray();
  const { page, nextCursor } = keysetSlice(fetched, PAGE_SIZE);
  return { rows: page.map(view), nextCursor };
}

function keepReplaced(sql: SqlStorage, id: string): void {
  const row = sql
    .exec<{ subject: string; html: string; content: string | null; draft: string | null; versionId: string | null }>(
      "SELECT subject, html, content, draft, published_version_id AS versionId FROM template WHERE id = ?",
      id,
    )
    .one();
  const keep = (subject: string, html: string | null, value: string | null) =>
    sql.exec(
      "INSERT INTO template_version (id, template_id, reason, subject, html, value, created_by, created_at) VALUES (?, ?, 'replaced', ?, ?, ?, 'api', ?)",
      newId("tpv"),
      id,
      subject,
      html,
      value,
      Date.now(),
    );
  // A published version is already in the history.
  if (row.versionId === null && row.html !== "") keep(row.subject, row.html, null);
  if (row.draft !== null) keep((JSON.parse(row.draft) as { subject: string }).subject, null, row.draft);
  pruneVersions(sql, id);
}

const VERSIONS_KEPT = 50;

/** The live version is kept however old it is. */
export function pruneVersions(sql: SqlStorage, id: string): void {
  sql.exec(
    `DELETE FROM template_version WHERE template_id = ?1
       AND id IS NOT (SELECT published_version_id FROM template WHERE id = ?1)
       AND id NOT IN (SELECT id FROM template_version WHERE template_id = ?1 ORDER BY created_at DESC, rowid DESC LIMIT ?2)`,
    id,
    VERSIONS_KEPT,
  );
}

export function updateTemplateRow(sql: SqlStorage, id: string, patch: Partial<TemplateInput>): TemplateView {
  const current = getTemplateRow(sql, id);
  if (!current) throw new RelayError("not found");
  const defined = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  const next = { ...current, ...defined } as TemplateView;
  if (next.event !== null && eventTaken(sql, current.appId, next.event, next.locale, id)) throw new RelayError("template event taken");
  // Writing the email itself goes live at once and replaces what the editor held, so that is kept as versions first.
  const rewritten = next.subject !== current.subject || next.html !== current.html || next.text !== current.text;
  if (rewritten) {
    keepReplaced(sql, id);
    sql.exec(
      "UPDATE template SET content = NULL, draft = NULL, rev = rev + 1, published_at = ?, published_version_id = NULL WHERE id = ?",
      Date.now(),
      id,
    );
  }
  sql.exec(
    `UPDATE template SET name = ?, event = ?, locale = ?, subject = ?, intro = ?, html = ?, text = ?, enabled = ?, updated_at = ? WHERE id = ?`,
    next.name,
    next.event,
    next.locale,
    next.subject,
    next.intro,
    next.html,
    next.text,
    next.enabled ? 1 : 0,
    Date.now(),
    id,
  );
  return getTemplateRow(sql, id)!;
}

// An automation names its template, so the template stays until the automation goes.
export function deleteTemplateRow(sql: SqlStorage, id: string): void {
  if (sql.exec("SELECT id FROM template WHERE id = ?", id).toArray().length === 0) throw new RelayError("not found");
  if (sql.exec("SELECT id FROM automation WHERE template_id = ? LIMIT 1", id).toArray().length > 0) throw new RelayError("template in use");
  sql.exec("DELETE FROM template_version WHERE template_id = ?", id);
  sql.exec("DELETE FROM template WHERE id = ?", id);
}

export function templateOverrideRows(sql: SqlStorage, appId: string): TemplateOverride[] {
  return sql
    .exec<Omit<TemplateOverride, "enabled"> & { enabled: number }>(
      "SELECT event, locale, subject, intro, enabled FROM template WHERE app_id = ? AND event IS NOT NULL ORDER BY created_at, id",
      appId,
    )
    .toArray()
    .map((r) => ({ ...r, enabled: r.enabled === 1 }));
}
