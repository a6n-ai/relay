-- For apps with no relay_outbox yet. Apps that already have one (Gharka) skip this file and set tenantColumn.
CREATE TABLE IF NOT EXISTS relay_outbox (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  tenant TEXT NOT NULL DEFAULT '',
  event TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  recipient_id TEXT NOT NULL,
  recipient_email TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL,
  lease_until INTEGER,
  last_error TEXT,
  relay_message_id TEXT,
  sent_at INTEGER
);
CREATE INDEX IF NOT EXISTS relay_outbox_due_idx ON relay_outbox (status, next_attempt_at);
