import type { EmailValue } from "@foundry/editor/protocol";
import { newId } from "../shared/ids";
import { type CampaignProblem } from "../shared/campaign-problems";
import { RelayError } from "../shared/errors";
import { readinessProblems } from "./automations";
import { getTemplateRow, pruneVersions } from "./templates";

// The editor's own JSON. This layer stores it unread; the service validates it.
export type EmailDraft = EmailValue;
export type RenderedDraft = { html: string; text: string };
export type VersionReason = "published" | "session" | "conversion" | "restore" | "replaced";
export type TemplateEditState = { rev: number; publishedAt: number | null; published: EmailDraft | null; draft: EmailDraft | null };
/** `value` is null for HTML written before the editor or through the API. */
export type TemplateVersion = { id: string; reason: VersionReason; createdBy: string; createdAt: number; subject: string; html: string | null; value: EmailDraft | null };
export type TemplateVersionSummary = Pick<TemplateVersion, "id" | "reason" | "createdBy" | "createdAt" | "subject"> & { live: boolean };
export type PublishResult =
  | { status: "published"; rev: number }
  | { status: "confirm"; automations: { id: string; name: string }[] }
  | { status: "not_ready"; automations: { id: string; name: string; problems: CampaignProblem[] }[] };

type Raw = { rev: number; publishedAt: number | null; versionId: string | null; content: string | null; draft: string | null; subject: string; html: string };

function raw(sql: SqlStorage, id: string): Raw {
  const row = sql
    .exec<Raw>(
      "SELECT rev, published_at AS publishedAt, published_version_id AS versionId, content, draft, subject, html FROM template WHERE id = ?",
      id,
    )
    .toArray()[0];
  if (!row) throw new RelayError("not found");
  return row;
}

const parse = (json: string | null) => (json === null ? null : (JSON.parse(json) as EmailDraft));

export function templateEditState(sql: SqlStorage, id: string): TemplateEditState {
  const row = raw(sql, id);
  return { rev: row.rev, publishedAt: row.publishedAt, published: parse(row.content), draft: parse(row.draft) };
}

/** Refuses a save made from an older copy, so two people cannot overwrite each other. */
function current(sql: SqlStorage, id: string, rev: number): Raw {
  const row = raw(sql, id);
  if (row.rev !== rev) throw new RelayError("template changed");
  return row;
}

export function saveDraftRow(sql: SqlStorage, id: string, rev: number, draft: EmailDraft): { rev: number } {
  current(sql, id, rev);
  sql.exec("UPDATE template SET draft = ?, rev = rev + 1, updated_at = ? WHERE id = ?", JSON.stringify(draft), Date.now(), id);
  return { rev: rev + 1 };
}

function insertVersion(sql: SqlStorage, id: string, reason: VersionReason, by: string, from: { subject: string; html: string | null; value: string | null }): string {
  const versionId = newId("tpv");
  sql.exec(
    "INSERT INTO template_version (id, template_id, reason, subject, html, value, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    versionId,
    id,
    reason,
    from.subject,
    from.html,
    from.value,
    by,
    Date.now(),
  );
  return versionId;
}

/** Keeps a copy of what is being edited: the draft, or the live email when there is no draft. */
export function saveVersionRow(sql: SqlStorage, id: string, reason: VersionReason, by: string): string {
  const row = raw(sql, id);
  const value = row.draft ?? row.content;
  const versionId = insertVersion(sql, id, reason, by, {
    subject: parse(value)?.subject ?? row.subject,
    html: value === null ? row.html : null,
    value,
  });
  pruneVersions(sql, id);
  return versionId;
}

export function publishDraftRow(
  sql: SqlStorage,
  id: string,
  input: { rev: number; rendered: RenderedDraft; confirmed: string[]; by: string },
  postalAddress: string | null,
): PublishResult {
  const row = current(sql, id, input.rev);
  const draft = parse(row.draft);
  if (!draft) throw new RelayError("nothing to publish");
  const before = getTemplateRow(sql, id)!;
  const after = { ...before, subject: draft.subject, ...input.rendered };
  const using = sql
    .exec<{ id: string; name: string; fromEmail: string; segmentId: string }>(
      "SELECT id, name, from_email AS fromEmail, segment_id AS segmentId FROM automation WHERE template_id = ? AND enabled = 1 ORDER BY created_at, id",
      id,
    )
    .toArray();
  // Only what this version breaks counts. A problem the automation already had is not a reason to refuse.
  const broken = using
    .map((auto) => {
      const had = readinessProblems(auto, before, postalAddress);
      return { id: auto.id, name: auto.name, problems: readinessProblems(auto, after, postalAddress).filter((p) => !had.includes(p)) };
    })
    .filter((auto) => auto.problems.length > 0);
  if (broken.length > 0) return { status: "not_ready", automations: broken };
  if (using.some((auto) => !input.confirmed.includes(auto.id))) return { status: "confirm", automations: using.map(({ id, name }) => ({ id, name })) };

  // HTML that was live before the editor has no version yet, so it gets one before it is replaced.
  if (row.versionId === null && row.html !== "") insertVersion(sql, id, "replaced", input.by, { subject: row.subject, html: row.html, value: null });
  const now = Date.now();
  const versionId = insertVersion(sql, id, "published", input.by, { subject: draft.subject, html: null, value: row.draft });
  sql.exec(
    `UPDATE template SET subject = ?, html = ?, text = ?, content = draft, draft = NULL, rev = rev + 1,
       published_at = ?, published_version_id = ?, updated_at = ? WHERE id = ?`,
    draft.subject,
    input.rendered.html,
    input.rendered.text,
    now,
    versionId,
    now,
    id,
  );
  pruneVersions(sql, id);
  return { status: "published", rev: input.rev + 1 };
}

export function listVersionRows(sql: SqlStorage, id: string): TemplateVersionSummary[] {
  const { versionId } = raw(sql, id);
  return sql
    .exec<Omit<TemplateVersionSummary, "live">>(
      `SELECT id, reason, created_by AS createdBy, created_at AS createdAt, subject FROM template_version
       WHERE template_id = ? ORDER BY created_at DESC, rowid DESC`,
      id,
    )
    .toArray()
    .map((v) => ({ ...v, live: v.id === versionId }));
}

export function getVersionRow(sql: SqlStorage, id: string, versionId: string): TemplateVersion {
  const row = sql
    .exec<Omit<TemplateVersion, "value"> & { value: string | null }>(
      `SELECT id, reason, created_by AS createdBy, created_at AS createdAt, subject, html, value FROM template_version
       WHERE template_id = ? AND id = ?`,
      id,
      versionId,
    )
    .toArray()[0];
  if (!row) throw new RelayError("not found");
  return { ...row, value: parse(row.value) };
}
