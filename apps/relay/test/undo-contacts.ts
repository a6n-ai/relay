// Puts a store back to when segments were lists. A test may have dropped some of the tables already.
export function undoCampaigns(sql: SqlStorage): void {
  if (sql.exec("SELECT 1 FROM pragma_table_info('campaign') WHERE name = 'archived_at'").toArray().length > 0) sql.exec("ALTER TABLE campaign DROP COLUMN archived_at");
  sql.exec("DROP TABLE IF EXISTS old_list_member");
  if (sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'wa_campaign'").toArray().length === 0) return;
  sql.exec(`DROP TABLE wa_campaign;
DROP INDEX wa_message_campaign_person;
DROP INDEX wa_message_campaign_status;
DROP INDEX wa_message_template_sent;
ALTER TABLE wa_message DROP COLUMN campaign_id;
ALTER TABLE wa_message DROP COLUMN campaign_person;
ALTER TABLE wa_conversation DROP COLUMN quiet;`);
}

export function undoSegments(sql: SqlStorage): void {
  undoCampaigns(sql);
  const has = (table: string) => sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", table).toArray().length > 0;
  for (const index of ["segment_app_created", "segment_import_ref", "segment_member_segment_contact", "segment_member_segment_created", "segment_member_contact", "automation_segment"]) {
    sql.exec(`DROP INDEX IF EXISTS ${index}`);
  }
  if (has("segment")) {
    sql.exec(`ALTER TABLE segment RENAME TO contact_list;
      CREATE INDEX contact_list_app_created ON contact_list (app_id, created_at, id);
      CREATE UNIQUE INDEX contact_list_import_ref ON contact_list (app_id, import_ref) WHERE import_ref IS NOT NULL;`);
  }
  if (has("segment_member")) {
    sql.exec(`ALTER TABLE segment_member RENAME TO contact_list_member;
      ALTER TABLE contact_list_member RENAME COLUMN segment_id TO list_id;
      CREATE UNIQUE INDEX contact_list_member_list_contact ON contact_list_member (list_id, contact_id);
      CREATE INDEX contact_list_member_list_created ON contact_list_member (list_id, created_at, id);
      CREATE INDEX contact_list_member_contact ON contact_list_member (contact_id);`);
  }
  if (has("automation")) sql.exec("ALTER TABLE automation RENAME COLUMN segment_id TO list_id; CREATE INDEX automation_list ON automation (list_id)");
  if (has("campaign")) sql.exec("ALTER TABLE campaign RENAME COLUMN segment_ids TO list_ids; UPDATE campaign SET audience_kind = 'lists' WHERE audience_kind = 'segments'");
}

// Puts a store back to how it was before contacts: members and labels keyed by email. Data in them is dropped.
export function undoContacts(sql: SqlStorage): void {
  undoSegments(sql);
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
