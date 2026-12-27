import { newId } from "../shared/ids";

export type ContactName = { firstName?: string; lastName?: string };

// One person per address across the workspace. A name counts as one thing: it fills a contact that has none, and never replaces
// one, so an app's import cannot rename another app's customer.
export function ensureContact(sql: SqlStorage, email: string, name: ContactName, now: number): string {
  const firstName = name.firstName || null;
  const lastName = name.lastName || null;
  const found = sql
    .exec<{ id: string; named: number }>("SELECT id, (first_name IS NOT NULL OR last_name IS NOT NULL) AS named FROM contact WHERE email = ?", email)
    .toArray()[0];
  if (found) {
    if (!found.named && (firstName || lastName))
      sql.exec("UPDATE contact SET first_name = ?, last_name = ?, updated_at = ? WHERE id = ?", firstName, lastName, now, found.id);
    return found.id;
  }
  const id = newId("con");
  sql.exec(
    "INSERT INTO contact (id, email, first_name, last_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    id, email, firstName, lastName, now, now,
  );
  return id;
}
