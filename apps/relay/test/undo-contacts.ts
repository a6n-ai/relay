// Puts a store back to how it was before contacts: members and labels keyed by email. Data in them is dropped.
export function undoContacts(sql: SqlStorage): void {
  const had = sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'contact_list_member'").toArray().length > 0;
  sql.exec("DROP TABLE IF EXISTS contact_list_member");
  sql.exec("DROP TABLE IF EXISTS contact");
  sql.exec("CREATE TABLE IF NOT EXISTS customer_label (email TEXT NOT NULL PRIMARY KEY, section TEXT, tags TEXT NOT NULL DEFAULT '[]', updated_at INTEGER NOT NULL)");
  // A test that dropped the lists as well is going back to before they existed.
  if (!had) return;
  sql.exec(`CREATE TABLE contact_list_member (
    id TEXT PRIMARY KEY NOT NULL, list_id TEXT NOT NULL, app_id TEXT NOT NULL, email TEXT NOT NULL,
    first_name TEXT, last_name TEXT, source TEXT NOT NULL, consent_at INTEGER NOT NULL, created_at INTEGER NOT NULL,
    CONSTRAINT member_email_lower CHECK (email = lower(trim(email))),
    CONSTRAINT member_source CHECK (source IN ('manual', 'import'))
  );
  CREATE UNIQUE INDEX contact_list_member_list_email ON contact_list_member (list_id, email);
  CREATE INDEX contact_list_member_list_created ON contact_list_member (list_id, created_at, id);
  CREATE INDEX contact_list_member_email ON contact_list_member (email);`);
}
