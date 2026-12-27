// Written by hand from the /api/v1 routes and the services behind them; apps/relay/test/sdk-contract.test.ts fails when they drift.
export type Page<T> = { data: T[]; nextCursor: string | null };

export type Stream = "transactional" | "tracked" | "marketing";
export type SuppressionReason = "unsubscribe" | "bounce" | "complaint" | "manual";
export type MessageStatus = "queued" | "sent" | "failed" | "suppressed";
export type ConsentSource = "purchase" | "express_optin" | "event_signup" | "import_other";

export type CampaignSummary = {
  id: string;
  appId: string;
  name: string;
  status: "draft" | "scheduled" | "sending" | "paused" | "sent" | "cancelled";
  fromEmail: string | null;
  subject: string;
  segmentIds: string[];
  audienceKind: "segments" | "hook";
  audienceQuery: string | null;
  scheduledAt: number | null;
  runSeq: number;
  startedAt: number | null;
  finishedAt: number | null;
  recipients: number;
  error: string | null;
  createdAt: number;
  updatedAt: number;
};
export type CampaignFilter = { q?: string; status?: CampaignSummary["status"] };
export type Campaign = CampaignSummary & { html: string; text: string; consoleUrl?: string };
export type CampaignInput = { name: string; templateId?: string; audienceKind?: "segments" | "hook"; audienceQuery?: string | null };
export type CampaignPatch = Partial<Pick<Campaign, "name" | "fromEmail" | "subject" | "html" | "text" | "segmentIds" | "audienceKind" | "audienceQuery">>;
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
export type RunStarted = { runSeq: number };
export type RunCancelled = { dropped: number };

export type MessageSummary = {
  id: string;
  appId: string;
  direction: "in" | "out";
  status: MessageStatus;
  fromEmail: string | null;
  toEmail: string | null;
  subject: string | null;
  error: string | null;
  createdAt: number;
  sentAt: number | null;
};
export type Attachment = { id: string; filename: string; contentType: string; sizeBytes: number; contentId: string | null; position: number };
export type Message = {
  id: string;
  appId: string;
  channel: string;
  direction: "in" | "out";
  stream: Stream;
  status: MessageStatus;
  idempotencyKey: string | null;
  event: string | null;
  campaignId: string | null;
  fromEmail: string | null;
  toEmail: string | null;
  subject: string | null;
  text: string | null;
  htmlKey: string | null;
  rawKey: string | null;
  sesMessageId: string | null;
  error: string | null;
  attempts: number;
  opens: number;
  clicks: number;
  createdAt: number;
  updatedAt: number;
  sentAt: number | null;
  sesRegion: string | null;
  fromName: string | null;
  claimedUntil: number | null;
  addressId: string | null;
  rfcMessageId: string | null;
  inReplyTo: string | null;
  rfcReferences: string | null;
  envelopeFrom: string | null;
  authResults: string | null;
  unsubscribedAt: number | null;
  mergeData: string | null;
  replyTo: string | null;
  html: string | null;
  attachments: Attachment[];
};

export type Automation = {
  id: string;
  appId: string;
  name: string;
  segmentId: string;
  templateId: string;
  fromEmail: string;
  delayHours: number;
  enabled: boolean;
  pending: number;
  sent: number;
  skipped: number;
  createdAt: number;
  updatedAt: number;
};
export type AutomationInput = { name: string; segmentId: string; templateId: string; fromEmail: string; delayHours: number };
export type AutomationPatch = Partial<Omit<AutomationInput, "segmentId">>;

export type SegmentSummary = {
  id: string;
  appId: string;
  name: string;
  consentSource: ConsentSource;
  consentNote: string | null;
  members: number;
  createdAt: number;
};

export type Template = {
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
export type TemplateSummary = Template;

export type Suppression = { email: string; reason: SuppressionReason; stream: Stream | null; createdAt: number };

export type SessionInput = {
  subject: { id: string; name?: string; email?: string };
  grants: Record<string, string[]>;
  origin: string;
  ttlSeconds?: number;
};
export type Session = { token: string; expiresAt: number };
