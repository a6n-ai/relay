// Shapes the console UI and the server modules both read. Type-only: nothing here may import app code.
import type { WorkspaceStatus } from "./limits";
import type { OrgRole } from "./roles";
import type { Grants } from "./permissions";
import type { Stream, SuppressionReason } from "./mail";

export const CAMPAIGN_STATUSES = ["draft", "scheduled", "sending", "paused", "sent", "cancelled"] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export type CampaignView = {
  id: string;
  appId: string;
  name: string;
  status: CampaignStatus;
  fromEmail: string | null;
  subject: string;
  html: string;
  text: string;
  segmentIds: string[];
  audienceKind: "segments" | "hook";
  audienceQuery: string | null;
  topicId: string | null;
  section: string | null;
  tags: string[];
  scheduledAt: number | null;
  runSeq: number;
  startedAt: number | null;
  finishedAt: number | null;
  /** Set on a finished campaign that was put out of the list. */
  archivedAt: number | null;
  recipients: number;
  error: string | null;
  createdAt: number;
  updatedAt: number;
};

export type AudiencePreview = { members: number; suppressed: number; lapsed: number; sendable: number };

export type CampaignStats = {
  total: number;
  queued: number;
  sent: number;
  failed: number;
  suppressed: number;
  delivered: number;
  opened: number;
  clicked: number;
  bounced: number;
  complained: number;
  unsubscribed: number;
};

export type ConsentSource = "purchase" | "express_optin" | "event_signup" | "import_other";

type MemberState = "subscribed" | "suppressed";

export const CONTACT_STATUSES = ["subscribed", "unsubscribed", "suppressed"] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];

export type SegmentRef = { id: string; name: string; appId: string };

export type ContactView = {
  id: string;
  email: string | null;
  phone: string | null;
  firstName: string | null;
  lastName: string | null;
  section: string | null;
  tags: string[];
  segments: SegmentRef[];
  /** Null when there is no email to send to, or the person is in no segment. */
  status: ContactStatus | null;
  createdAt: number;
};

export type ContactDetailView = ContactView & {
  memberships: { memberId: string; segmentId: string; name: string; appId: string; consentSource: ConsentSource; consentAt: number | null; whatsappConsentAt: number | null }[];
  /** Segments this person could join. */
  otherSegments: SegmentRef[];
  optedOut: string[];
  topics: { name: string; appId: string; subscribed: boolean }[];
  labels: { sections: string[]; tags: string[] };
};

export type ContactChatView = { id: string; numberId: string; phone: string; status: "open" | "solved"; lastMessageAt: number; preview: string };

/** A contact with the mail and chats its reader can open. */
export type ContactPageView = ContactDetailView & { mail: ContactMailView[]; chats: ContactChatView[] };

export type SegmentView = {
  id: string;
  appId: string;
  name: string;
  consentSource: ConsentSource;
  consentNote: string | null;
  members: number;
  /** Members who said yes to email, and to WhatsApp. */
  emailMembers: number;
  whatsappMembers: number;
  createdAt: number;
};

export type MemberView = {
  id: string;
  contactId: string;
  email: string | null;
  phone: string | null;
  firstName: string | null;
  lastName: string | null;
  source: "manual" | "import";
  /** Null when the person was added by phone only: they never said yes to email. */
  consentAt: number | null;
  whatsappConsentAt: number | null;
  state: MemberState | null;
  optedOut: string[];
  createdAt: number;
};

export type TemplateView = {
  id: string;
  appId: string;
  name: string;
  event: string | null;
  locale: string;
  subject: string;
  intro: string | null;
  html: string;
  text: string;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
};

export type AutomationView = {
  id: string;
  appId: string;
  name: string;
  segmentId: string;
  templateId: string;
  fromEmail: string;
  topicId: string | null;
  delayHours: number;
  enabled: boolean;
  pending: number;
  sent: number;
  skipped: number;
  createdAt: number;
  updatedAt: number;
};

// No payloadKey and no response body: the console shows status, attempts and the fixed reason only.
export type DeliveryView = {
  id: string;
  messageId: string;
  event: string;
  status: "pending" | "sent" | "failed";
  attempts: number;
  responseStatus: number | null;
  lastError: string | null;
  nextAttemptAt: number;
  createdAt: number;
  updatedAt: number;
};

export type Shell = {
  user: { id: string; email: string; name: string };
  platformAdmin: boolean;
  active: { id: string; name: string; slug: string; status: WorkspaceStatus; roles: OrgRole[]; grants: Grants } | null;
  workspaces: { id: string; name: string }[];
  // Archived apps stay in the list so labels on old records resolve; pickers go through liveApps().
  apps: { id: string; name: string; archivedAt: Date | null }[];
};

export type BlockSource = "link" | "one-click" | "admin" | "ses";
export type BlockView = { email: string; reason: SuppressionReason; stream: Stream | null; source: BlockSource | null; campaignRef: string | null; campaignName: string | null; createdAt: number };
export type BlockQuery = { reasons?: SuppressionReason[]; streams?: (Stream | "all")[]; sources?: BlockSource[]; from?: number; to?: number; search?: string; sort?: "time" | "address" | "stream" | "reason"; dir?: "asc" | "desc"; offset?: number; limit?: number };
export type BlockImportRow = { email: string; reason: SuppressionReason; stream: Stream | null; source?: BlockSource | null; campaignRef?: string | null; campaignName?: string | null; createdAt: number };
export type BlockSummary = Record<"total" | "last30" | "thisMonth", Record<SuppressionReason, number>>;

export type MailDeliveryStatus = "queued" | "sent" | "delivered" | "bounced" | "failed" | "suppressed";

export type ThreadAttachmentView = {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  contentId: string | null;
  position: number;
};

export type MailboxView = { id: string; email: string; unread: number };
export type MailRailView = { mailboxes: MailboxView[]; unread: number };

export type SentCampaignView = {
  id: string;
  appId: string;
  name: string;
  subject: string;
  section: string | null;
  tags: string[];
  recipients: number;
  sentAt: number;
};

export type ThreadSummaryView = {
  threadId: string;
  appId: string;
  subject: string | null;
  counterpartName: string | null;
  counterpartEmail: string | null;
  mailboxEmail: string | null;
  lastDirection: "in" | "out";
  lastIsMine: boolean;
  snippet: string;
  lastAt: number;
  unread: boolean;
  messageCount: number;
};

export type ThreadMessageView = {
  id: string;
  direction: "in" | "out";
  fromEmail: string | null;
  fromName: string | null;
  toEmail: string | null;
  subject: string | null;
  text: string | null;
  htmlSafe: string | null;
  blockedRemote: number;
  writtenBy: string | null;
  writtenByName: string | null;
  deliveryStatus: MailDeliveryStatus;
  createdAt: number;
  attachments: ThreadAttachmentView[];
};

// Whether the reader can answer this conversation, and if not, why, so the page can say so instead of hiding the box.
export type ReplyView = { allowed: boolean; reason: string | null; from: string | null; to: string | null };

export type ThreadDetailView = {
  threadId: string;
  appId: string;
  subject: string | null;
  counterpartName: string | null;
  counterpartEmail: string | null;
  mailboxEmails: string[];
  latestMessageId: string;
  messages: ThreadMessageView[];
  reply: ReplyView;
};

export type ContactMailView = {
  id: string;
  kind: "campaign" | "received" | "reply" | "app";
  appId: string;
  subject: string | null;
  text: string | null;
  at: number;
  opens: number;
  clicks: number;
  threadId: string | null;
  campaignId: string | null;
  campaignName: string | null;
  section: string | null;
  tags: string[];
};

export type AccessView = {
  grants: { id: string; kind: "member" | "team"; targetId: string; label: string }[];
  // People and teams that can be given access.
  members: { id: string; label: string }[];
  teams: { id: string; label: string }[];
};
