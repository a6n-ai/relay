import type { EditorContent } from "@foundry/editor/content";
import { RelayError } from "../shared/errors";
import { PAGE_KINDS, type PageKind, type PageStatus, type PageSummary } from "../shared/pages";

// The editor's own JSON. This layer stores it unread; the service validates it.
export type PageState = PageSummary & { rev: number; content: EditorContent | null };
type Row = { content: string | null; rev: number; publishedRev: number | null; publishedAt: number | null };

function read(sql: SqlStorage, appId: string, kind: PageKind): Row {
  const row = sql
    .exec<Row>("SELECT content, rev, published_rev AS publishedRev, published_at AS publishedAt FROM app_page WHERE app_id = ? AND kind = ?", appId, kind)
    .toArray()[0];
  return row ?? { content: null, rev: 0, publishedRev: null, publishedAt: null };
}

const statusOf = (row: Row): PageStatus => (row.content === null ? "default" : row.rev === row.publishedRev ? "live" : "draft");

export function pageState(sql: SqlStorage, appId: string, kind: PageKind): PageState {
  const row = read(sql, appId, kind);
  return {
    kind,
    status: statusOf(row),
    publishedAt: row.publishedAt,
    rev: row.rev,
    content: row.content === null ? null : (JSON.parse(row.content) as EditorContent),
  };
}

export const listPageRows = (sql: SqlStorage, appId: string): PageSummary[] =>
  PAGE_KINDS.map((kind) => {
    const row = read(sql, appId, kind);
    return { kind, status: statusOf(row), publishedAt: row.publishedAt };
  });

/** Refuses a change made from an older copy, so two people cannot overwrite each other. */
function current(sql: SqlStorage, appId: string, kind: PageKind, rev: number): Row {
  const row = read(sql, appId, kind);
  if (row.rev !== rev) throw new RelayError("page changed");
  return row;
}

export function savePageRow(sql: SqlStorage, appId: string, kind: PageKind, rev: number, content: EditorContent, now = Date.now()): { rev: number } {
  current(sql, appId, kind, rev);
  sql.exec(
    `INSERT INTO app_page (app_id, kind, content, rev, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (app_id, kind) DO UPDATE SET content = excluded.content, rev = excluded.rev, updated_at = excluded.updated_at`,
    appId,
    kind,
    JSON.stringify(content),
    rev + 1,
    now,
  );
  return { rev: rev + 1 };
}

export function publishPageRow(sql: SqlStorage, appId: string, kind: PageKind, rev: number, html: string, now = Date.now()): void {
  if (current(sql, appId, kind, rev).content === null) throw new RelayError("nothing to publish");
  sql.exec("UPDATE app_page SET html = ?, published_rev = rev, published_at = ? WHERE app_id = ? AND kind = ?", html, now, appId, kind);
}

export function resetPageRow(sql: SqlStorage, appId: string, kind: PageKind, rev: number, now = Date.now()): void {
  current(sql, appId, kind, rev);
  sql.exec(
    "UPDATE app_page SET content = NULL, html = NULL, published_rev = NULL, published_at = NULL, rev = rev + 1, updated_at = ? WHERE app_id = ? AND kind = ?",
    now,
    appId,
    kind,
  );
}

/** The published page of the app that sent this email. */
export const publishedPageOf = (sql: SqlStorage, messageId: string, kind: PageKind): string | null =>
  sql
    .exec<{ html: string | null }>("SELECT p.html FROM app_page p JOIN message m ON m.app_id = p.app_id WHERE m.id = ? AND p.kind = ?", messageId, kind)
    .toArray()[0]?.html ?? null;
