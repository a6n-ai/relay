export type BounceKind = "permanent" | "temporary" | "unknown";

/** What the mail provider said about a bounce, as it is stored with the event. */
export type BounceFacts = { bounceType?: string; bounceSubType?: string; diagnostic?: string };

// The receiving server's own words can be any length.
export const DIAGNOSTIC_MAX = 500;

const REASON: Record<string, string> = {
  NoEmail: "The address does not exist",
  Suppressed: "The address bounced before, so it was not tried again",
  OnAccountSuppressionList: "The address bounced or complained before, so it was not tried again",
  UnsubscribedRecipient: "The person unsubscribed",
  MailboxFull: "The mailbox is full",
  MessageTooLarge: "The email is too large",
  ContentRejected: "The email's content was refused",
  AttachmentRejected: "An attachment was refused",
  CustomTimeoutExceeded: "The receiving server took too long",
};

const KIND_REASON: Record<BounceKind, string> = {
  permanent: "The address cannot receive mail",
  temporary: "The receiving server could not take it at the time",
  unknown: "No reason given",
};

export function describeBounce({ bounceType, bounceSubType, diagnostic }: BounceFacts): { kind: BounceKind; reason: string; diagnostic: string | null } {
  const kind = bounceType === "Permanent" ? "permanent" : bounceType === "Transient" ? "temporary" : "unknown";
  return { kind, reason: REASON[bounceSubType ?? ""] ?? KIND_REASON[kind], diagnostic: diagnostic ?? null };
}

export function parseBounce(detail: string | null): ReturnType<typeof describeBounce> {
  return describeBounce(detail ? (JSON.parse(detail) as BounceFacts) : {});
}

export type BounceView = {
  id: string;
  messageId: string;
  fromEmail: string | null;
  toEmail: string | null;
  createdAt: number;
  kind: BounceKind;
  reason: string;
  diagnostic: string | null;
};

/** Mail sent from one domain in the last BOUNCE_DAYS days, and how many of those emails bounced. */
export type DomainBounces = { domain: string; sent: number; bounced: number };

export const BOUNCE_DAYS = 30;
