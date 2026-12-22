-- tenant is '' when an app has no tenants: NULLs are distinct in a unique index, so a NULL tenant would let a retried send insert twice.
CREATE TABLE IF NOT EXISTS inbox_notification (
  id TEXT PRIMARY KEY,
  tenant TEXT NOT NULL DEFAULT '',
  subject TEXT,
  event TEXT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link TEXT,
  idempotency_key TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER
);
CREATE INDEX IF NOT EXISTS inbox_notification_tenant_subject_created_idx ON inbox_notification (tenant, subject, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS inbox_notification_tenant_created_idx ON inbox_notification (tenant, created_at DESC, id DESC) WHERE subject IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS inbox_notification_idempotency_uq ON inbox_notification (tenant, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS inbox_notification_expires_idx ON inbox_notification (expires_at) WHERE expires_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS inbox_notification_state (
  notification_id TEXT NOT NULL REFERENCES inbox_notification(id) ON DELETE CASCADE,
  subject TEXT NOT NULL,
  tenant TEXT NOT NULL DEFAULT '',
  read_at INTEGER,
  archived_at INTEGER,
  PRIMARY KEY (notification_id, subject)
);
CREATE INDEX IF NOT EXISTS inbox_notification_state_subject_idx ON inbox_notification_state (tenant, subject, notification_id);
