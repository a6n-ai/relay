import { backfillThreads } from "./threads";

// Test seam: counts committed migration scripts and calls to migrate, so tests can prove each runs once and migrate runs once per DO.
export const applied = { count: 0, calls: 0 };

const THREAD_SUMMARY = `
CREATE TABLE thread_summary (
  address_id TEXT NOT NULL,
  thread_id TEXT NOT NULL,
  app_id TEXT NOT NULL,
  subject TEXT,
  last_at INTEGER NOT NULL,
  last_in_at INTEGER,
  message_count INTEGER NOT NULL,
  last_message_id TEXT NOT NULL,
  last_direction TEXT NOT NULL,
  last_from_email TEXT,
  last_from_name TEXT,
  last_written_by TEXT,
  last_text TEXT,
  has_sent INTEGER NOT NULL,
  cp_direction TEXT NOT NULL,
  cp_from_email TEXT,
  cp_from_name TEXT,
  cp_to_email TEXT,
  PRIMARY KEY (address_id, thread_id)
);
CREATE INDEX thread_summary_walk ON thread_summary (address_id, last_at DESC, thread_id DESC);
CREATE INDEX thread_summary_thread ON thread_summary (thread_id);
`;

const MAIL_THREADS = `
ALTER TABLE message ADD COLUMN thread_id TEXT;
ALTER TABLE message ADD COLUMN written_by TEXT;
ALTER TABLE message ADD COLUMN content_hash TEXT;
CREATE INDEX message_thread ON message (thread_id, created_at, id);
CREATE INDEX message_app_rfc ON message (app_id, rfc_message_id);

CREATE TABLE message_mailbox (
  message_id TEXT NOT NULL,
  address_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, address_id)
);
CREATE INDEX message_mailbox_address ON message_mailbox (address_id, message_id);

CREATE TABLE thread_read (
  thread_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  read_at INTEGER NOT NULL,
  PRIMARY KEY (thread_id, user_id)
);
`;

// Index + 1 is the stored schema_version. test/do-schema-drift.test.ts checks the result against client-schema.ts.
// A campaign's section is one free-text label; tags are a JSON array. Sections need no table: the list is whatever campaigns use.
const CAMPAIGN_LABELS = `
ALTER TABLE campaign ADD COLUMN section TEXT;
ALTER TABLE campaign ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';
`;

// A customer is an email address, not a record, so labels live in their own table keyed by it. IF NOT EXISTS keeps a rewound DO able to rerun this.
const CUSTOMER_LABELS = `
CREATE TABLE IF NOT EXISTS customer_label (
  email TEXT NOT NULL PRIMARY KEY,
  section TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL
);
`;

// Lists became segments. The campaign column default stays 'lists', so every insert names its audience_kind.
const WHATSAPP_CAMPAIGNS = `
CREATE TABLE wa_campaign (
  id TEXT PRIMARY KEY NOT NULL,
  app_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  number_id TEXT NOT NULL,
  name TEXT NOT NULL,
  template_name TEXT NOT NULL,
  template_language TEXT NOT NULL,
  values_json TEXT NOT NULL,
  meta_media_id TEXT,
  preview TEXT NOT NULL,
  segment_ids TEXT NOT NULL,
  status TEXT NOT NULL,
  run_seq INTEGER NOT NULL,
  cursor TEXT,
  waiting INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created_by TEXT NOT NULL,
  scheduled_at INTEGER NOT NULL,
  started_at INTEGER,
  finished_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CONSTRAINT wa_campaign_status CHECK (status IN ('scheduled', 'sending', 'paused', 'sent', 'cancelled'))
);
CREATE INDEX wa_campaign_created ON wa_campaign (created_at, id);
ALTER TABLE wa_conversation ADD COLUMN quiet INTEGER NOT NULL DEFAULT 0;
ALTER TABLE wa_message ADD COLUMN campaign_id TEXT;
ALTER TABLE wa_message ADD COLUMN campaign_person TEXT;
CREATE UNIQUE INDEX wa_message_campaign_person ON wa_message (campaign_id, campaign_person) WHERE campaign_id IS NOT NULL;
CREATE INDEX wa_message_campaign_status ON wa_message (campaign_id, status) WHERE campaign_id IS NOT NULL;
CREATE INDEX wa_message_template_sent ON wa_message (created_at) WHERE direction = 'out' AND type = 'template';`;

const SEGMENTS = `
ALTER TABLE contact_list RENAME TO segment;
ALTER TABLE contact_list_member RENAME TO segment_member;
ALTER TABLE segment_member RENAME COLUMN list_id TO segment_id;
ALTER TABLE automation RENAME COLUMN list_id TO segment_id;
ALTER TABLE campaign RENAME COLUMN list_ids TO segment_ids;
UPDATE campaign SET audience_kind = 'segments' WHERE audience_kind = 'lists';
DROP INDEX contact_list_app_created;
DROP INDEX contact_list_import_ref;
DROP INDEX contact_list_member_list_contact;
DROP INDEX contact_list_member_list_created;
DROP INDEX contact_list_member_contact;
DROP INDEX automation_list;
CREATE INDEX segment_app_created ON segment (app_id, created_at, id);
CREATE UNIQUE INDEX segment_import_ref ON segment (app_id, import_ref) WHERE import_ref IS NOT NULL;
CREATE UNIQUE INDEX segment_member_segment_contact ON segment_member (segment_id, contact_id);
CREATE INDEX segment_member_segment_created ON segment_member (segment_id, created_at, id);
CREATE INDEX segment_member_contact ON segment_member (contact_id);
CREATE INDEX automation_segment ON automation (segment_id);
`;

const WHATSAPP = `
CREATE TABLE IF NOT EXISTS wa_contact (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL,
  phone TEXT,
  bsuid TEXT,
  username TEXT,
  profile_name TEXT,
  contact_id TEXT,
  linked_phone TEXT,
  name_used INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CONSTRAINT wa_contact_identity CHECK (phone IS NOT NULL OR bsuid IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS wa_contact_phone ON wa_contact (account_id, phone) WHERE phone IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS wa_contact_bsuid ON wa_contact (account_id, bsuid) WHERE bsuid IS NOT NULL;
CREATE INDEX IF NOT EXISTS wa_contact_person ON wa_contact (contact_id);
CREATE INDEX IF NOT EXISTS wa_contact_unlinked ON wa_contact (created_at)
  WHERE contact_id IS NULL OR phone IS NOT linked_phone OR (profile_name IS NOT NULL AND name_used = 0);
CREATE TABLE IF NOT EXISTS wa_conversation (
  id TEXT PRIMARY KEY NOT NULL,
  contact_id TEXT NOT NULL,
  number_id TEXT NOT NULL,
  status TEXT NOT NULL,
  assignee_id TEXT,
  last_inbound_at INTEGER,
  last_message_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CONSTRAINT wa_conversation_status CHECK (status IN ('open', 'solved'))
);
CREATE UNIQUE INDEX IF NOT EXISTS wa_conversation_unique ON wa_conversation (contact_id, number_id);
CREATE INDEX IF NOT EXISTS wa_conversation_list ON wa_conversation (number_id, status, last_message_at);
CREATE TABLE IF NOT EXISTS wa_message (
  id TEXT PRIMARY KEY NOT NULL,
  conversation_id TEXT NOT NULL,
  number_id TEXT NOT NULL,
  app_id TEXT NOT NULL,
  direction TEXT NOT NULL,
  type TEXT NOT NULL,
  preview TEXT,
  payload TEXT NOT NULL,
  sent_by TEXT,
  status TEXT NOT NULL,
  meta_message_id TEXT,
  idempotency_key TEXT,
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  claimed_until INTEGER,
  not_before INTEGER,
  retry_until INTEGER,
  code_enc TEXT,
  occurred_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CONSTRAINT wa_message_direction CHECK (direction IN ('out', 'in')),
  CONSTRAINT wa_message_status CHECK (status IN ('queued', 'sent', 'delivered', 'read', 'failed', 'unknown', 'received'))
);
CREATE UNIQUE INDEX IF NOT EXISTS wa_message_idempotency ON wa_message (app_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS wa_message_meta ON wa_message (number_id, meta_message_id) WHERE meta_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS wa_message_conversation ON wa_message (conversation_id, occurred_at, id);
CREATE INDEX IF NOT EXISTS wa_message_status ON wa_message (status, updated_at);
CREATE TABLE IF NOT EXISTS wa_message_event (
  message_id TEXT NOT NULL,
  status TEXT NOT NULL,
  error TEXT,
  occurred_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, status)
);
CREATE TABLE IF NOT EXISTS wa_media (
  message_id TEXT PRIMARY KEY NOT NULL,
  meta_media_id TEXT,
  kind TEXT NOT NULL,
  content_type TEXT NOT NULL,
  filename TEXT,
  status TEXT NOT NULL,
  r2_key TEXT,
  size INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CONSTRAINT wa_media_status CHECK (status IN ('pending', 'ready', 'failed'))
);
CREATE INDEX IF NOT EXISTS wa_media_key ON wa_media (r2_key);
CREATE TABLE IF NOT EXISTS wa_upload (
  id TEXT PRIMARY KEY NOT NULL,
  app_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  content_type TEXT NOT NULL,
  filename TEXT,
  size INTEGER NOT NULL,
  r2_key TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS wa_upload_created ON wa_upload (created_at);
CREATE TABLE IF NOT EXISTS wa_template (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL,
  name TEXT NOT NULL,
  language TEXT NOT NULL,
  category TEXT NOT NULL,
  status TEXT NOT NULL,
  reason TEXT,
  components TEXT NOT NULL,
  synced_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS wa_template_name ON wa_template (account_id, name, language);
CREATE TABLE IF NOT EXISTS wa_note (
  id TEXT PRIMARY KEY NOT NULL,
  conversation_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS wa_note_conversation ON wa_note (conversation_id, created_at);
CREATE TABLE IF NOT EXISTS wa_read (
  conversation_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  read_at INTEGER NOT NULL,
  PRIMARY KEY (conversation_id, user_id)
);
CREATE TABLE IF NOT EXISTS wa_optout (
  identity_hash TEXT PRIMARY KEY NOT NULL,
  source TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  CONSTRAINT wa_optout_source CHECK (source IN ('customer', 'team'))
);
DROP INDEX IF EXISTS webhook_delivery_unique;
CREATE UNIQUE INDEX webhook_delivery_unique ON webhook_delivery (webhook_id, message_id, event, payload_key);
`;

export const CLIENT_MIGRATIONS: readonly string[] = [
  `
CREATE TABLE message (
  id TEXT PRIMARY KEY NOT NULL,
  app_id TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'email',
  direction TEXT NOT NULL,
  stream TEXT NOT NULL,
  status TEXT NOT NULL,
  idempotency_key TEXT,
  event TEXT,
  campaign_id TEXT,
  from_email TEXT,
  to_email TEXT,
  subject TEXT,
  text TEXT,
  html_key TEXT,
  raw_key TEXT,
  ses_message_id TEXT,
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  opens INTEGER NOT NULL DEFAULT 0,
  clicks INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  sent_at INTEGER,
  CONSTRAINT message_channel CHECK (channel = 'email'),
  CONSTRAINT message_direction CHECK (direction IN ('out', 'in')),
  CONSTRAINT message_stream CHECK (stream IN ('transactional', 'tracked', 'marketing')),
  CONSTRAINT message_status CHECK (status IN ('queued', 'sent', 'failed', 'suppressed'))
);
CREATE INDEX message_status_created_at ON message (status, created_at);
CREATE INDEX message_campaign_status ON message (campaign_id, status);
CREATE INDEX message_to_email ON message (to_email);
CREATE UNIQUE INDEX message_app_idempotency_unique ON message (app_id, idempotency_key);

CREATE TABLE suppression (
  email TEXT PRIMARY KEY NOT NULL,
  reason TEXT NOT NULL,
  stream TEXT,
  created_at INTEGER NOT NULL,
  CONSTRAINT suppression_email_lower CHECK (email = lower(trim(email))),
  CONSTRAINT suppression_reason CHECK (reason IN ('unsubscribe', 'bounce', 'complaint', 'manual')),
  CONSTRAINT suppression_stream CHECK (stream IS NULL OR stream IN ('transactional', 'tracked', 'marketing'))
);

CREATE TABLE audit_log (
  id TEXT PRIMARY KEY NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT,
  data TEXT,
  created_at INTEGER NOT NULL
);
`,
`
ALTER TABLE message ADD COLUMN ses_region TEXT;
ALTER TABLE message ADD COLUMN from_name TEXT;
ALTER TABLE message ADD COLUMN claimed_until INTEGER;
CREATE INDEX message_ses_message_id ON message (ses_message_id);

CREATE TABLE message_event (
  id TEXT PRIMARY KEY NOT NULL,
  message_id TEXT NOT NULL,
  type TEXT NOT NULL,
  sns_message_id TEXT NOT NULL UNIQUE,
  recipient TEXT,
  detail TEXT,
  occurred_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  CONSTRAINT message_event_type CHECK (type IN ('Send', 'Delivery', 'Bounce', 'Complaint', 'Reject', 'DeliveryDelay', 'RenderingFailure', 'Open', 'Click'))
);
CREATE INDEX message_event_message ON message_event (message_id, occurred_at);
`,
`
ALTER TABLE message ADD COLUMN address_id TEXT;
ALTER TABLE message ADD COLUMN rfc_message_id TEXT;
ALTER TABLE message ADD COLUMN in_reply_to TEXT;
ALTER TABLE message ADD COLUMN rfc_references TEXT;
ALTER TABLE message ADD COLUMN envelope_from TEXT;
ALTER TABLE message ADD COLUMN auth_results TEXT;
CREATE UNIQUE INDEX message_raw_key_unique ON message (raw_key);
CREATE UNIQUE INDEX message_in_rfc_unique ON message (app_id, rfc_message_id) WHERE direction = 'in';
CREATE INDEX message_address_created ON message (address_id, created_at);

CREATE TABLE attachment (
  id TEXT PRIMARY KEY NOT NULL,
  message_id TEXT NOT NULL,
  app_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  content_id TEXT,
  r2_key TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX attachment_message_position ON attachment (message_id, position);

CREATE TABLE webhook (
  id TEXT PRIMARY KEY NOT NULL,
  app_id TEXT NOT NULL,
  url TEXT NOT NULL,
  secret_enc TEXT NOT NULL,
  events TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX webhook_app ON webhook (app_id);

CREATE TABLE webhook_delivery (
  id TEXT PRIMARY KEY NOT NULL,
  webhook_id TEXT NOT NULL,
  app_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  event TEXT NOT NULL,
  payload_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL,
  claimed_until INTEGER,
  last_error TEXT,
  response_status INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CONSTRAINT webhook_delivery_status CHECK (status IN ('pending', 'sent', 'failed'))
);
CREATE UNIQUE INDEX webhook_delivery_unique ON webhook_delivery (webhook_id, message_id, event);
CREATE INDEX webhook_delivery_status ON webhook_delivery (status, updated_at);

CREATE TABLE inbound_failure (
  id TEXT PRIMARY KEY NOT NULL,
  raw_key TEXT NOT NULL UNIQUE,
  app_id TEXT,
  address_id TEXT,
  envelope_from TEXT,
  envelope_to TEXT NOT NULL,
  auth_results TEXT,
  received_at INTEGER NOT NULL,
  error TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
`,
`
CREATE INDEX message_direction_created ON message (direction, created_at, id);
CREATE INDEX message_in_reply_to ON message (in_reply_to);
CREATE INDEX webhook_delivery_webhook_created ON webhook_delivery (webhook_id, created_at, id);
`,
`
ALTER TABLE webhook_delivery ADD COLUMN retried_at INTEGER;
`,
`
ALTER TABLE message ADD COLUMN unsubscribed_at INTEGER;
ALTER TABLE message ADD COLUMN merge_data TEXT;
CREATE TABLE contact_list (
  id TEXT PRIMARY KEY NOT NULL, app_id TEXT NOT NULL, name TEXT NOT NULL,
  consent_source TEXT NOT NULL, consent_note TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  CONSTRAINT contact_list_consent CHECK (consent_source IN ('purchase', 'express_optin', 'event_signup', 'import_other'))
);
CREATE INDEX contact_list_app_created ON contact_list (app_id, created_at, id);
CREATE TABLE contact_list_member (
  id TEXT PRIMARY KEY NOT NULL, list_id TEXT NOT NULL, app_id TEXT NOT NULL, email TEXT NOT NULL,
  first_name TEXT, last_name TEXT, source TEXT NOT NULL, consent_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  CONSTRAINT member_email_lower CHECK (email = lower(trim(email))),
  CONSTRAINT member_source CHECK (source IN ('manual', 'import'))
);
CREATE UNIQUE INDEX contact_list_member_list_email ON contact_list_member (list_id, email);
CREATE INDEX contact_list_member_list_created ON contact_list_member (list_id, created_at, id);
CREATE INDEX contact_list_member_email ON contact_list_member (email);
CREATE TABLE marketing_optout (email TEXT NOT NULL, domain TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (email, domain));
CREATE TABLE campaign (
  id TEXT PRIMARY KEY NOT NULL, app_id TEXT NOT NULL, name TEXT NOT NULL,
  stream TEXT NOT NULL DEFAULT 'marketing', status TEXT NOT NULL DEFAULT 'draft',
  from_email TEXT, subject TEXT NOT NULL DEFAULT '', html TEXT NOT NULL DEFAULT '', text TEXT NOT NULL DEFAULT '',
  list_ids TEXT NOT NULL DEFAULT '[]', scheduled_at INTEGER, run_seq INTEGER NOT NULL DEFAULT 0,
  cursor TEXT, recipients INTEGER NOT NULL DEFAULT 0, error TEXT, postal_address TEXT,
  queued INTEGER NOT NULL DEFAULT 0, sent INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0,
  suppressed INTEGER NOT NULL DEFAULT 0, delivered INTEGER NOT NULL DEFAULT 0, opened INTEGER NOT NULL DEFAULT 0,
  clicked INTEGER NOT NULL DEFAULT 0, bounced INTEGER NOT NULL DEFAULT 0, complained INTEGER NOT NULL DEFAULT 0,
  unsubscribed INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER, finished_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  CONSTRAINT campaign_stream CHECK (stream IN ('transactional', 'tracked', 'marketing')),
  CONSTRAINT campaign_status CHECK (status IN ('draft', 'scheduled', 'sending', 'paused', 'sent', 'cancelled'))
);
CREATE INDEX campaign_created ON campaign (created_at, id);
`,
`
CREATE TABLE template (
  id TEXT PRIMARY KEY NOT NULL, app_id TEXT NOT NULL, name TEXT NOT NULL,
  event TEXT, locale TEXT NOT NULL DEFAULT 'en', subject TEXT NOT NULL DEFAULT '', intro TEXT,
  html TEXT NOT NULL DEFAULT '', text TEXT NOT NULL DEFAULT '', enabled INTEGER NOT NULL DEFAULT 1,
  import_ref TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX template_app_event ON template (app_id, event, locale) WHERE event IS NOT NULL;
CREATE UNIQUE INDEX template_import_ref ON template (app_id, import_ref) WHERE import_ref IS NOT NULL;
CREATE INDEX template_app_created ON template (app_id, created_at, id);
CREATE TABLE automation (
  id TEXT PRIMARY KEY NOT NULL, app_id TEXT NOT NULL, name TEXT NOT NULL, list_id TEXT NOT NULL,
  template_id TEXT NOT NULL, from_email TEXT NOT NULL, delay_hours INTEGER NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  CONSTRAINT automation_delay CHECK (delay_hours BETWEEN 0 AND 720)
);
CREATE INDEX automation_list ON automation (list_id);
CREATE TABLE automation_run (
  automation_id TEXT NOT NULL, email TEXT NOT NULL, due_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', message_id TEXT, error TEXT, created_at INTEGER NOT NULL,
  PRIMARY KEY (automation_id, email),
  CONSTRAINT automation_run_status CHECK (status IN ('pending', 'sent', 'skipped'))
);
CREATE INDEX automation_run_due ON automation_run (status, due_at);
CREATE TABLE audience_hook (
  app_id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL, url TEXT, binding TEXT, secret_enc TEXT,
  enabled INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  CONSTRAINT audience_hook_kind CHECK (kind IN ('https', 'binding'))
);
ALTER TABLE campaign ADD COLUMN audience_kind TEXT NOT NULL DEFAULT 'lists';
ALTER TABLE campaign ADD COLUMN audience_query TEXT;
ALTER TABLE campaign ADD COLUMN template_id TEXT;
ALTER TABLE campaign ADD COLUMN import_ref TEXT;
ALTER TABLE contact_list ADD COLUMN import_ref TEXT;
CREATE UNIQUE INDEX campaign_import_ref ON campaign (app_id, import_ref) WHERE import_ref IS NOT NULL;
CREATE UNIQUE INDEX contact_list_import_ref ON contact_list (app_id, import_ref) WHERE import_ref IS NOT NULL;
`,
`
ALTER TABLE message ADD COLUMN reply_to TEXT;
`,
`
DROP TABLE IF EXISTS audit_log;
`,
// One block per (email, reason). An all-streams unsubscribe splits in two, so no stream it blocked is released.
`
CREATE TABLE suppression_new (
  email TEXT NOT NULL,
  reason TEXT NOT NULL,
  stream TEXT,
  source TEXT,
  campaign_ref TEXT,
  campaign_name TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (email, reason),
  CONSTRAINT suppression_email_lower CHECK (email = lower(trim(email))),
  CONSTRAINT suppression_reason CHECK (reason IN ('unsubscribe', 'bounce', 'complaint', 'manual')),
  CONSTRAINT suppression_stream CHECK (stream IS NULL OR stream IN ('transactional', 'tracked', 'marketing')),
  CONSTRAINT suppression_source CHECK (source IS NULL OR source IN ('link', 'one-click', 'admin', 'ses'))
);
INSERT INTO suppression_new (email, reason, stream, created_at)
  SELECT email, reason, stream, created_at FROM suppression WHERE NOT (reason = 'unsubscribe' AND stream IS NULL);
INSERT INTO suppression_new (email, reason, stream, created_at)
  SELECT email, 'manual', NULL, created_at FROM suppression WHERE reason = 'unsubscribe' AND stream IS NULL
  ON CONFLICT(email, reason) DO UPDATE SET stream = NULL;
INSERT INTO suppression_new (email, reason, stream, created_at)
  SELECT email, 'unsubscribe', 'marketing', created_at FROM suppression WHERE reason = 'unsubscribe' AND stream IS NULL;
DROP TABLE suppression;
ALTER TABLE suppression_new RENAME TO suppression;
ALTER TABLE marketing_optout ADD COLUMN source TEXT;
ALTER TABLE marketing_optout ADD COLUMN campaign_ref TEXT;
ALTER TABLE marketing_optout ADD COLUMN campaign_name TEXT;
`,
MAIL_THREADS,
THREAD_SUMMARY,
CAMPAIGN_LABELS,
CUSTOMER_LABELS,
// Which app a block came from; NULL for older rows and ones added by the team.
"ALTER TABLE suppression ADD COLUMN app_id TEXT;",
// Attempts per delivery, chosen for each webhook. Existing webhooks keep the 6 they had.
"ALTER TABLE webhook ADD COLUMN max_attempts INTEGER NOT NULL DEFAULT 6;",
// The editor. subject, html and text stay the live email, so sending reads what it always read. Existing templates are live.
`ALTER TABLE template ADD COLUMN content TEXT;
ALTER TABLE template ADD COLUMN draft TEXT;
ALTER TABLE template ADD COLUMN rev INTEGER NOT NULL DEFAULT 0;
ALTER TABLE template ADD COLUMN published_at INTEGER;
ALTER TABLE template ADD COLUMN published_version_id TEXT;
UPDATE template SET published_at = updated_at;
CREATE TABLE template_version (
  id TEXT PRIMARY KEY NOT NULL, template_id TEXT NOT NULL, reason TEXT NOT NULL, subject TEXT NOT NULL,
  html TEXT, value TEXT, created_by TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX template_version_template ON template_version (template_id, created_at);`,
// The editor in campaigns. What goes out is kept apart from the draft, so unscheduling returns to the email as written.
// Rows scheduled before this have no sent copy: their html already holds it.
`ALTER TABLE campaign ADD COLUMN content TEXT;
ALTER TABLE campaign ADD COLUMN rev INTEGER NOT NULL DEFAULT 0;
ALTER TABLE campaign ADD COLUMN undo TEXT;
ALTER TABLE campaign ADD COLUMN sent_html TEXT;
ALTER TABLE campaign ADD COLUMN sent_text TEXT;`,
// Topics. The topic sits on each message, so a choice made after scheduling still counts when it is sent.
`CREATE TABLE topic (
  id TEXT PRIMARY KEY NOT NULL, app_id TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  default_on INTEGER NOT NULL, is_public INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX topic_app ON topic (app_id);
CREATE TABLE topic_choice (
  email TEXT NOT NULL, topic_id TEXT NOT NULL, subscribed INTEGER NOT NULL, source TEXT NOT NULL, updated_at INTEGER NOT NULL,
  PRIMARY KEY (email, topic_id)
);
CREATE INDEX topic_choice_topic ON topic_choice (topic_id);
CREATE TABLE preference_undo (message_id TEXT PRIMARY KEY NOT NULL, at INTEGER NOT NULL, before TEXT NOT NULL);
CREATE TABLE app_page (
  app_id TEXT NOT NULL, kind TEXT NOT NULL, content TEXT, rev INTEGER NOT NULL DEFAULT 0,
  html TEXT, published_rev INTEGER, published_at INTEGER, updated_at INTEGER NOT NULL,
  PRIMARY KEY (app_id, kind)
);
ALTER TABLE campaign ADD COLUMN topic_id TEXT;
ALTER TABLE automation ADD COLUMN topic_id TEXT;
ALTER TABLE message ADD COLUMN topic_id TEXT;`,
  `CREATE INDEX message_event_bounce ON message_event (occurred_at, id) WHERE type = 'Bounce';`,
// One person per workspace. List members point at a contact in place of holding an address and a name, and customer labels move onto it.
// Members keep their ids, sources and dates. A person named differently in two lists keeps the newest name.
`CREATE TABLE contact (
  id TEXT PRIMARY KEY NOT NULL, email TEXT, phone TEXT, first_name TEXT, last_name TEXT,
  section TEXT, tags TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  CONSTRAINT contact_email_lower CHECK (email = lower(trim(email))),
  CONSTRAINT contact_phone_shape CHECK (phone GLOB '+[1-9]*')
);
CREATE UNIQUE INDEX contact_email ON contact (email);
CREATE UNIQUE INDEX contact_phone ON contact (phone);
CREATE INDEX contact_created ON contact (created_at, id);
INSERT INTO contact (id, email, first_name, last_name, created_at, updated_at)
  SELECT 'con_' || hex(randomblob(6)), email, NULLIF(first_name, ''), NULLIF(last_name, ''), first_at, first_at FROM (
    SELECT email, first_name, last_name, MIN(created_at) OVER (PARTITION BY email) AS first_at,
      ROW_NUMBER() OVER (
        PARTITION BY email
        ORDER BY (COALESCE(first_name, '') = '' AND COALESCE(last_name, '') = ''), created_at DESC, id DESC
      ) AS place
    FROM contact_list_member
  ) WHERE place = 1;
INSERT INTO contact (id, email, created_at, updated_at)
  SELECT 'con_' || hex(randomblob(6)), lower(trim(email)), MIN(updated_at), MIN(updated_at) FROM customer_label WHERE true
  GROUP BY lower(trim(email)) ON CONFLICT (email) DO NOTHING;
UPDATE contact SET section = l.section, tags = l.tags FROM customer_label l WHERE contact.email = lower(trim(l.email));
CREATE TABLE contact_list_member_next (
  id TEXT PRIMARY KEY NOT NULL, list_id TEXT NOT NULL, app_id TEXT NOT NULL, contact_id TEXT NOT NULL,
  source TEXT NOT NULL, consent_at INTEGER, whatsapp_consent_at INTEGER, created_at INTEGER NOT NULL,
  CONSTRAINT member_source CHECK (source IN ('manual', 'import'))
);
INSERT INTO contact_list_member_next (id, list_id, app_id, contact_id, source, consent_at, created_at)
  SELECT m.id, m.list_id, m.app_id, c.id, m.source, m.consent_at, m.created_at
  FROM contact_list_member m LEFT JOIN contact c ON c.email = m.email;
DROP TABLE contact_list_member;
ALTER TABLE contact_list_member_next RENAME TO contact_list_member;
CREATE UNIQUE INDEX contact_list_member_list_contact ON contact_list_member (list_id, contact_id);
CREATE INDEX contact_list_member_list_created ON contact_list_member (list_id, created_at, id);
CREATE INDEX contact_list_member_contact ON contact_list_member (contact_id);
DROP TABLE customer_label;`,
WHATSAPP,
SEGMENTS,
WHATSAPP_CAMPAIGNS,
];

// PRAGMA user_version is rejected by DO SQL (SQLITE_AUTH), so the version lives in sync KV.
// KV and SQL share one SQLite store, so each script and its version commit together.
export function migrate(storage: DurableObjectStorage): number {
  applied.calls++;
  let version = storage.kv.get<number>("schema_version") ?? 0;
  for (; version < CLIENT_MIGRATIONS.length; version++) {
    const next = version + 1;
    storage.transactionSync(() => {
      if (CLIENT_MIGRATIONS[version] === MAIL_THREADS) {
        const pre = storage.sql
          .exec<{ maxAt: number | null; n: number }>("SELECT max(created_at) AS maxAt, count(*) AS n FROM message")
          .one();
        if (pre.n > 0 && pre.maxAt !== null) {
          storage.kv.put("mail_read_baseline", pre.maxAt);
        }
      }
      storage.sql.exec(CLIENT_MIGRATIONS[version]);
      if (CLIENT_MIGRATIONS[version] === MAIL_THREADS) {
        backfillThreads(storage.sql);
      }
      storage.kv.put("schema_version", next);
    });
    applied.count++;
  }
  return version;
}
