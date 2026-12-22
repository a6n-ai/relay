export type Channel = "in_app" | "email";
export type Kind = "transactional" | "marketing";

export interface PrefRow {
  channel: Channel;
  kind: Kind;
  enabled: boolean;
}

/** A SQL fragment with positional `?` parameters. */
export interface Fragment {
  sql: string;
  params: unknown[];
}

export interface ColumnInfo {
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
  pk: number;
}

/** The only thing the engine knows about a database. `prepare` builds a statement the app puts in its own atomic batch. */
export interface StorageAdapter<TStmt = unknown> {
  prepare(sql: string, params: unknown[]): TStmt;
  all<T>(sql: string, params?: unknown[]): Promise<T[]>;
  run(sql: string, params?: unknown[]): Promise<{ changes: number }>;
  tableInfo(table: string): Promise<ColumnInfo[]>;
}

export interface EmailMessage {
  to: string;
  event: string;
  idempotencyKey: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailTransport {
  send(msg: EmailMessage): Promise<{ status: "sent" | "suppressed" | "failed"; messageId?: string }>;
}

export interface EventDef {
  channels: Channel[];
  kind?: Kind;
}

export interface InAppRendered {
  title: string;
  body: string;
  link?: string | null;
  expiresAt?: number | null;
}

export interface EmailRendered {
  subject: string;
  html: string;
  text: string;
}

export interface OutboxRow<TEvent extends string> {
  tenant: string;
  event: TEvent;
  recipientId: string;
  payload: Record<string, unknown>;
}

/** Where an email address comes from when the caller gives an id and no address, so the lookup runs inside the caller's batch. */
export interface RecipientTable {
  table: string;
  idColumn: string;
  emailColumn: string;
  /** Set when the table is scoped by tenant; the lookup then also requires the tenant to match. */
  tenantColumn?: string;
  /** The signed-in user the bell belongs to. With this set, `notify` needs no `subject`: the bell row is written for that person, or not at all when the column is empty. */
  subjectColumn?: string;
}

export type EngineReport =
  | { kind: "schema_mismatch"; errors: string[] }
  | { kind: "outbox_send_failed"; outboxId: string; tenant: string; event: string; attempts: number; lastError: string };

export interface EngineConfig<TEvent extends string, TStmt = unknown> {
  storage: StorageAdapter<TStmt>;
  events: Record<TEvent, EventDef>;
  channels: {
    in_app?: {
      render(input: { event: TEvent | null; vars: Record<string, unknown>; tenant: string }): InAppRendered | null;
    };
    email?: {
      transport: EmailTransport;
      /** Default "relay_outbox". */
      outboxTable?: string;
      /** Default "tenant"; Gharka's outbox calls it "organization_id". */
      tenantColumn?: string;
      recipients?: RecipientTable;
      render(row: OutboxRow<TEvent>): Promise<EmailRendered | null>;
    };
  };
  /** Pings the bell after the batch commits. Failures are swallowed: the feed is still right on the next fetch. */
  realtime?: { publish(subject: string, tenant: string): Promise<void> };
  onReport?: (report: EngineReport) => void;
  now?: () => number;
  newId?: () => string;
}

export interface NotifyInput<TEvent extends string> {
  /** null or "" for an app with no tenants. */
  tenant: string | null;
  /** The signed-in user the bell belongs to. Leave out to use the recipient row's `subjectColumn`. */
  subject?: string;
  event: TEvent;
  idempotencyKey: string;
  vars: Record<string, unknown>;
  channels?: Channel[];
  prefs?: PrefRow[];
  suppressed?: Channel[];
  /** The email recipient: an id looked up in `recipients`, or an address. */
  emailTo?: { id: string; email?: string | null };
  /** The notification exists only if this holds. For a conditional write, in the same batch. */
  guard?: Fragment;
}

export interface AnnounceInput<TEvent extends string> {
  tenant: string | null;
  event: TEvent | null;
  idempotencyKey: string;
  title?: string;
  body?: string;
  link?: string | null;
  expiresAt?: number | null;
  vars?: Record<string, unknown>;
  /** Also mail these people. The bell copy is one row for everyone. */
  emailRecipients?: { id: string; email?: string | null }[];
  channels?: Channel[];
}

export interface PlannedSend<TStmt = unknown> {
  statements: TStmt[];
  /** Call after the batch commits. Never throws. */
  afterCommit(): Promise<void>;
  inAppIncluded: boolean;
  emailIncluded: boolean;
}

export interface SessionContext {
  subject: string;
  tenant: string | null;
  /** An announcement made before this time is not shown to the account. */
  accountCreatedAt: number;
}

export interface FeedItem {
  publicId: string;
  event: string | null;
  title: string;
  body: string;
  href: string | null;
  readAt: number | null;
  createdAt: number;
}

export interface FeedPage {
  items: FeedItem[];
  unread: number;
  nextCursor: string | null;
}

export interface SchemaCheckResult {
  ok: boolean;
  errors: string[];
}

export interface NotificationEngine<TEvent extends string, TStmt = unknown> {
  notify(input: NotifyInput<TEvent>): Promise<PlannedSend<TStmt>>;
  /** `notify` without the schema check, for a caller that builds its batch without awaiting. Run `checkSchema` in CI to cover what the check would catch. */
  plan(input: NotifyInput<TEvent>): PlannedSend<TStmt>;
  announce(input: AnnounceInput<TEvent>): Promise<PlannedSend<TStmt>>;
  flushOutbox(opts?: { limit?: number }): Promise<{ claimed: number; sent: number; failed: number; nextDueAt: number | null }>;
  prune(opts?: { retentionMs?: number; batchSize?: number }): Promise<{ deletedNotifications: number }>;
  checkSchema(): Promise<SchemaCheckResult>;
  feed(session: SessionContext, opts?: { cursor?: string | null; limit?: number }): Promise<FeedPage>;
  markRead(session: SessionContext, publicIds?: string[]): Promise<number>;
  archive(session: SessionContext, publicIds?: string[]): Promise<number>;
}
