export const STREAMS = ["transactional", "tracked", "marketing"] as const;
export type Stream = (typeof STREAMS)[number];

export const MESSAGE_STATUSES = ["queued", "sent", "failed", "suppressed"] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];

/** What the console shows: a stored "sent" splits in two once the recipient opens the mail. The API keeps the stored status. */
export const SHOWN_STATUSES = ["queued", "sent", "opened", "failed", "suppressed"] as const;
export type ShownStatus = (typeof SHOWN_STATUSES)[number];
export const shownStatus = (m: { status: MessageStatus; opened: boolean }): ShownStatus => (m.status === "sent" && m.opened ? "opened" : m.status);

export const SUPPRESSION_REASONS = ["unsubscribe", "bounce", "complaint", "manual"] as const;
export type SuppressionReason = (typeof SUPPRESSION_REASONS)[number];

export const MAILBOX_RECEIVED = "mailbox.received";
export const MESSAGE_BOUNCED = "message.bounced";
export const MESSAGE_COMPLAINED = "message.complained";
export const WHATSAPP_RECEIVED = "whatsapp.received";
export const WHATSAPP_STATUS = "whatsapp.status";
export const WEBHOOK_EVENTS = [MAILBOX_RECEIVED, MESSAGE_BOUNCED, MESSAGE_COMPLAINED, WHATSAPP_RECEIVED, WHATSAPP_STATUS] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export const MAIL_TABS = ["all", "unread", "sent", "campaigns"] as const;
export type MailTab = (typeof MAIL_TABS)[number];
