import type { EmailValue } from "@foundry/editor/protocol";
import { RelayError } from "../shared/errors";

// html and text always hold the rendered draft, so checks, tests and the API read what they always read.
export type CampaignEditState = { rev: number; value: EmailValue | null; canUndo: boolean };
type Rendered = { html: string; text: string };
type Row = { status: string; rev: number; subject: string; html: string; text: string; content: string | null; undo: string | null };
type Kept = Pick<Row, "subject" | "html" | "text" | "content">;

function read(sql: SqlStorage, id: string): Row {
  const row = sql.exec<Row>("SELECT status, rev, subject, html, text, content, undo FROM campaign WHERE id = ?", id).toArray()[0];
  if (!row) throw new RelayError("not found");
  return row;
}

/** Refuses a change to a scheduled or sent campaign, and one made from an older copy. */
function editable(sql: SqlStorage, id: string, rev: number): Row {
  const row = read(sql, id);
  if (row.status !== "draft") throw new RelayError("campaign not editable");
  if (row.rev !== rev) throw new RelayError("campaign changed");
  return row;
}

export function campaignEditState(sql: SqlStorage, id: string): CampaignEditState {
  const row = read(sql, id);
  // The subject can also be changed on its own, so its column wins over the copy inside the content.
  const value = row.content === null ? null : { ...(JSON.parse(row.content) as EmailValue), subject: row.subject };
  return { rev: row.rev, value, canUndo: row.undo !== null };
}

export function saveCampaignDraftRow(
  sql: SqlStorage,
  id: string,
  input: { rev: number; value: EmailValue; rendered: Rendered; converted: boolean },
): { rev: number } {
  const row = editable(sql, id, input.rev);
  // The first save of an email written as HTML turns it into the editor's own, so the HTML is kept too.
  const converted = input.converted || (row.content === null && row.html.trim() !== "");
  const before: Kept = { subject: row.subject, html: row.html, text: row.text, content: row.content };
  sql.exec(
    "UPDATE campaign SET subject = ?, html = ?, text = ?, content = ?, undo = ?, rev = rev + 1, updated_at = ? WHERE id = ?",
    input.value.subject,
    input.rendered.html,
    input.rendered.text,
    JSON.stringify(input.value),
    converted ? JSON.stringify(before) : row.undo,
    Date.now(),
    id,
  );
  return { rev: row.rev + 1 };
}

/** Puts back the email from before the last switch between visual and HTML. */
export function undoCampaignConversionRow(sql: SqlStorage, id: string, rev: number): { rev: number } {
  const row = editable(sql, id, rev);
  if (row.undo === null) throw new RelayError("nothing to undo");
  const kept = JSON.parse(row.undo) as Kept;
  sql.exec(
    "UPDATE campaign SET subject = ?, html = ?, text = ?, content = ?, undo = NULL, rev = rev + 1, updated_at = ? WHERE id = ?",
    kept.subject,
    kept.html,
    kept.text,
    kept.content,
    Date.now(),
    id,
  );
  return { rev: row.rev + 1 };
}
