export const DAY_MS = 86_400_000;

export const ID_MAX = 64;
// A webhook create or patch body: a URL, a few events and a name.
export const WEBHOOK_BODY_MAX = 65_536;
export const NAME_MAX = 80;
// Better Auth's api-key plugin refuses longer names.
export const KEY_NAME_MAX = 32;
export const TEMPLATE_NAME_MAX = 120;
export const EMAIL_MAX = 254;
export const URL_MAX = 2048;
export const SUBJECT_MAX = 300;
export const MEMBERS_IMPORT_MAX = 1000;
/** A replace has to carry the whole list, so it takes more than an import does. */
export const MEMBERS_REPLACE_MAX = 10_000;
export const MEMBER_SEARCH_MAX = 100;
export const CSV_IMPORT_MAX_BYTES = 2_000_000;
export const BODY_MAX = 500_000;
/** Gmail cuts off a message past this size. */
export const HTML_WARN_BYTES = 102 * 1024;
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const CONSENT_NOTE_MAX = 500;
export const AUDIENCE_QUERY_MAX = 1000;
export const LABEL_MAX = 40;
export const TAGS_MAX = 10;
export const AUTOMATION_DELAY_MAX = 720;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

export const PAGE_SIZE = 50;

/** Addresses a workspace can receive mail on during the beta, closed ones included. */
export const MAILBOXES_MAX = 100;
export const DEFAULT_MONTHLY_QUOTA = 10_000;
export const MAX_MONTHLY_QUOTA = 100_000_000;
export const DEFAULT_DAILY_QUOTA = 500;
export const MAX_INVITES_PER_DAY = 10_000;

export const WORKSPACE_STATUSES = ["active", "suspended"] as const;
export type WorkspaceStatus = (typeof WORKSPACE_STATUSES)[number];

// The one reading of a workspace status: suspended pauses writes and sending, nothing else.
export const isSuspended = (status: string | null | undefined) => status === "suspended";

/** Attempts Relay makes on one webhook delivery. Each webhook picks its own number, up to the most. */
export const WEBHOOK_ATTEMPTS_DEFAULT = 6;
export const WEBHOOK_ATTEMPTS_MOST = 10;

/** Seconds Relay waits after this failed attempt: doubles from a minute, up to an hour. */
export function webhookRetryDelaySeconds(attempt: number): number {
  return Math.min(60 * 2 ** (attempt - 1), 3600);
}
export const TOPIC_DESCRIPTION_MAX = 200;
