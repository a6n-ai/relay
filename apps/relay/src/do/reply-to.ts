import { emailSchema } from "../shared/schemas";

/** The Reply-To the email was saved with. Null means the sender address's own setting applies. */
export function savedReplyTo(sql: SqlStorage, table: "campaign" | "template", id: string): string | null {
  const row = sql.exec<{ replyTo: string | null }>(`SELECT json_extract(content, '$.replyTo') AS replyTo FROM ${table} WHERE id = ?`, id).toArray()[0];
  return emailSchema.safeParse(row?.replyTo).data ?? null;
}
