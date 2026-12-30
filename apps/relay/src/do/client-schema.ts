import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { newId } from "../shared/ids";

// The migrations in migrations.ts are what runs.
export const message = sqliteTable(
  "message",
  {
    id: text("id").primaryKey().$defaultFn(() => newId("msg")),
    appId: text("app_id").notNull(),
    channel: text("channel").notNull().default("email"),
    direction: text("direction").notNull(),
    stream: text("stream").notNull(),
    status: text("status").notNull(),
    idempotencyKey: text("idempotency_key"),
    event: text("event"),
    campaignId: text("campaign_id"),
    topicId: text("topic_id"),
    fromEmail: text("from_email"),
    toEmail: text("to_email"),
    subject: text("subject"),
    text: text("text"),
    htmlKey: text("html_key"),
    rawKey: text("raw_key"),
    sesMessageId: text("ses_message_id"),
    error: text("error"),
    attempts: integer("attempts").notNull().default(0),
    opens: integer("opens").notNull().default(0),
    clicks: integer("clicks").notNull().default(0),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    sentAt: integer("sent_at"),
    sesRegion: text("ses_region"),
    fromName: text("from_name"),
    claimedUntil: integer("claimed_until"),
    addressId: text("address_id"),
    rfcMessageId: text("rfc_message_id"),
    contentHash: text("content_hash"),
    inReplyTo: text("in_reply_to"),
    rfcReferences: text("rfc_references"),
    envelopeFrom: text("envelope_from"),
    authResults: text("auth_results"),
    unsubscribedAt: integer("unsubscribed_at"),
    mergeData: text("merge_data"),
    replyTo: text("reply_to"),
    threadId: text("thread_id"),
    writtenBy: text("written_by"),
  },
  (t) => [
    check("message_channel", sql`${t.channel} = 'email'`),
    check("message_direction", sql`${t.direction} IN ('out', 'in')`),
    check("message_stream", sql`${t.stream} IN ('transactional', 'tracked', 'marketing')`),
    check("message_status", sql`${t.status} IN ('queued', 'sent', 'failed', 'suppressed')`),
    index("message_status_created_at").on(t.status, t.createdAt),
    index("message_campaign_status").on(t.campaignId, t.status),
    index("message_to_email").on(t.toEmail),
    uniqueIndex("message_app_idempotency_unique").on(t.appId, t.idempotencyKey),
    index("message_ses_message_id").on(t.sesMessageId),
    uniqueIndex("message_raw_key_unique").on(t.rawKey),
    uniqueIndex("message_in_rfc_unique").on(t.appId, t.rfcMessageId).where(sql`${t.direction} = 'in'`),
    index("message_address_created").on(t.addressId, t.createdAt),
    index("message_direction_created").on(t.direction, t.createdAt, t.id),
    index("message_in_reply_to").on(t.inReplyTo),
    index("message_thread").on(t.threadId, t.createdAt, t.id),
    index("message_app_rfc").on(t.appId, t.rfcMessageId),
  ],
);

export const messageMailbox = sqliteTable(
  "message_mailbox",
  {
    messageId: text("message_id").notNull(),
    addressId: text("address_id").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.messageId, t.addressId] }),
    index("message_mailbox_address").on(t.addressId, t.messageId),
  ],
);

export const threadRead = sqliteTable(
  "thread_read",
  {
    threadId: text("thread_id").notNull(),
    userId: text("user_id").notNull(),
    readAt: integer("read_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.threadId, t.userId] })],
);

export const threadSummary = sqliteTable(
  "thread_summary",
  {
    addressId: text("address_id").notNull(),
    threadId: text("thread_id").notNull(),
    appId: text("app_id").notNull(),
    subject: text("subject"),
    lastAt: integer("last_at").notNull(),
    lastInAt: integer("last_in_at"),
    messageCount: integer("message_count").notNull(),
    lastMessageId: text("last_message_id").notNull(),
    lastDirection: text("last_direction").notNull(),
    lastFromEmail: text("last_from_email"),
    lastFromName: text("last_from_name"),
    lastWrittenBy: text("last_written_by"),
    lastText: text("last_text"),
    hasSent: integer("has_sent").notNull(),
    cpDirection: text("cp_direction").notNull(),
    cpFromEmail: text("cp_from_email"),
    cpFromName: text("cp_from_name"),
    cpToEmail: text("cp_to_email"),
  },
  (t) => [
    primaryKey({ columns: [t.addressId, t.threadId] }),
    index("thread_summary_walk").on(t.addressId, sql`${t.lastAt} desc`, sql`${t.threadId} desc`),
    index("thread_summary_thread").on(t.threadId),
  ],
);

export const messageEvent = sqliteTable(
  "message_event",
  {
    id: text("id").primaryKey().$defaultFn(() => newId("mev")),
    messageId: text("message_id").notNull(),
    type: text("type").notNull(),
    snsMessageId: text("sns_message_id").notNull().unique(),
    recipient: text("recipient"),
    detail: text("detail"),
    occurredAt: integer("occurred_at").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    check(
      "message_event_type",
      sql`${t.type} IN ('Send', 'Delivery', 'Bounce', 'Complaint', 'Reject', 'DeliveryDelay', 'RenderingFailure', 'Open', 'Click')`,
    ),
    index("message_event_message").on(t.messageId, t.occurredAt),
    index("message_event_bounce").on(t.occurredAt, t.id).where(sql`${t.type} = 'Bounce'`),
  ],
);

export const suppression = sqliteTable(
  "suppression",
  {
    email: text("email").notNull(),
    reason: text("reason").notNull(),
    stream: text("stream"),
    source: text("source"),
    campaignRef: text("campaign_ref"),
    campaignName: text("campaign_name"),
    createdAt: integer("created_at").notNull(),
    appId: text("app_id"),
  },
  (t) => [
    primaryKey({ columns: [t.email, t.reason] }),
    check("suppression_email_lower", sql`${t.email} = lower(trim(${t.email}))`),
    check("suppression_reason", sql`${t.reason} IN ('unsubscribe', 'bounce', 'complaint', 'manual')`),
    check("suppression_stream", sql`${t.stream} IS NULL OR ${t.stream} IN ('transactional', 'tracked', 'marketing')`),
    check("suppression_source", sql`${t.source} IS NULL OR ${t.source} IN ('link', 'one-click', 'admin', 'ses')`),
  ],
);

export const attachment = sqliteTable(
  "attachment",
  {
    id: text("id").primaryKey().$defaultFn(() => newId("att")),
    messageId: text("message_id").notNull(),
    appId: text("app_id").notNull(),
    position: integer("position").notNull(),
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    contentId: text("content_id"),
    r2Key: text("r2_key").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [uniqueIndex("attachment_message_position").on(t.messageId, t.position)],
);

export const webhook = sqliteTable(
  "webhook",
  {
    id: text("id").primaryKey().$defaultFn(() => newId("whk")),
    appId: text("app_id").notNull(),
    url: text("url").notNull(),
    secretEnc: text("secret_enc").notNull(),
    events: text("events").notNull(),
    enabled: integer("enabled").notNull().default(1),
    maxAttempts: integer("max_attempts").notNull().default(6),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [index("webhook_app").on(t.appId)],
);

export const webhookDelivery = sqliteTable(
  "webhook_delivery",
  {
    id: text("id").primaryKey().$defaultFn(() => newId("whd")),
    webhookId: text("webhook_id").notNull(),
    appId: text("app_id").notNull(),
    messageId: text("message_id").notNull(),
    event: text("event").notNull(),
    payloadKey: text("payload_key").notNull(),
    status: text("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: integer("next_attempt_at").notNull(),
    claimedUntil: integer("claimed_until"),
    lastError: text("last_error"),
    responseStatus: integer("response_status"),
    retriedAt: integer("retried_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    check("webhook_delivery_status", sql`${t.status} IN ('pending', 'sent', 'failed')`),
    uniqueIndex("webhook_delivery_unique").on(t.webhookId, t.messageId, t.event, t.payloadKey),
    index("webhook_delivery_status").on(t.status, t.updatedAt),
    index("webhook_delivery_webhook_created").on(t.webhookId, t.createdAt, t.id),
  ],
);

export const inboundFailure = sqliteTable("inbound_failure", {
  id: text("id").primaryKey().$defaultFn(() => newId("ibf")),
  rawKey: text("raw_key").notNull().unique(),
  appId: text("app_id"),
  addressId: text("address_id"),
  envelopeFrom: text("envelope_from"),
  envelopeTo: text("envelope_to").notNull(),
  authResults: text("auth_results"),
  receivedAt: integer("received_at").notNull(),
  error: text("error").notNull(),
  attempts: integer("attempts").notNull().default(1),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

// Mirrors migrations.ts; the SQL there is what runs.
export const segment = sqliteTable(
  "segment",
  {
    id: text("id").primaryKey().$defaultFn(() => newId("ctl")),
    appId: text("app_id").notNull(),
    name: text("name").notNull(),
    consentSource: text("consent_source").notNull(),
    consentNote: text("consent_note"),
    importRef: text("import_ref"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    check("contact_list_consent", sql`${t.consentSource} IN ('purchase', 'express_optin', 'event_signup', 'import_other')`),
    index("segment_app_created").on(t.appId, t.createdAt, t.id),
    uniqueIndex("segment_import_ref").on(t.appId, t.importRef).where(sql`${t.importRef} IS NOT NULL`),
  ],
);

// Relay's own copy of a person, one per workspace. Unsubscribes, blocks and topic choices stay keyed by address, so nothing done to a contact lifts one.
export const contact = sqliteTable(
  "contact",
  {
    id: text("id").primaryKey().$defaultFn(() => newId("con")),
    email: text("email"),
    phone: text("phone"),
    firstName: text("first_name"),
    lastName: text("last_name"),
    section: text("section"),
    tags: text("tags").notNull().default("[]"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    check("contact_email_lower", sql`${t.email} = lower(trim(${t.email}))`),
    check("contact_phone_shape", sql`${t.phone} GLOB '+[1-9]*'`),
    uniqueIndex("contact_email").on(t.email),
    uniqueIndex("contact_phone").on(t.phone),
    index("contact_created").on(t.createdAt, t.id),
  ],
);

export const segmentMember = sqliteTable(
  "segment_member",
  {
    id: text("id").primaryKey().$defaultFn(() => newId("clm")),
    segmentId: text("segment_id").notNull(),
    appId: text("app_id").notNull(),
    contactId: text("contact_id").notNull(),
    source: text("source").notNull(),
    consentAt: integer("consent_at"),
    whatsappConsentAt: integer("whatsapp_consent_at"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    check("member_source", sql`${t.source} IN ('manual', 'import')`),
    uniqueIndex("segment_member_segment_contact").on(t.segmentId, t.contactId),
    index("segment_member_segment_created").on(t.segmentId, t.createdAt, t.id),
    index("segment_member_contact").on(t.contactId),
  ],
);

export const marketingOptout = sqliteTable(
  "marketing_optout",
  {
    email: text("email").notNull(),
    domain: text("domain").notNull(),
    createdAt: integer("created_at").notNull(),
    source: text("source"),
    campaignRef: text("campaign_ref"),
    campaignName: text("campaign_name"),
  },
  (t) => [primaryKey({ columns: [t.email, t.domain] })],
);

export const topic = sqliteTable(
  "topic",
  {
    id: text("id").primaryKey().$defaultFn(() => newId("top")),
    appId: text("app_id").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    defaultOn: integer("default_on").notNull(),
    isPublic: integer("is_public").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [index("topic_app").on(t.appId)],
);

export const topicChoice = sqliteTable(
  "topic_choice",
  {
    email: text("email").notNull(),
    topicId: text("topic_id").notNull(),
    subscribed: integer("subscribed").notNull(),
    source: text("source").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.email, t.topicId] }), index("topic_choice_topic").on(t.topicId)],
);

// What the last press on an unsubscribe page changed, so it can be taken back.
export const preferenceUndo = sqliteTable("preference_undo", {
  messageId: text("message_id").primaryKey(),
  at: integer("at").notNull(),
  before: text("before").notNull(),
});

// An app's own unsubscribe and success pages.
export const appPage = sqliteTable(
  "app_page",
  {
    appId: text("app_id").notNull(),
    kind: text("kind").notNull(),
    // Null once someone goes back to the default page. The row stays, so its revision never repeats.
    content: text("content"),
    rev: integer("rev").notNull().default(0),
    html: text("html"),
    publishedRev: integer("published_rev"),
    publishedAt: integer("published_at"),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.appId, t.kind] })],
);

export const campaign = sqliteTable(
  "campaign",
  {
    id: text("id").primaryKey().$defaultFn(() => newId("cmp")),
    appId: text("app_id").notNull(),
    name: text("name").notNull(),
    stream: text("stream").notNull().default("marketing"),
    status: text("status").notNull().default("draft"),
    fromEmail: text("from_email"),
    subject: text("subject").notNull().default(""),
    html: text("html").notNull().default(""),
    text: text("text").notNull().default(""),
    segmentIds: text("segment_ids").notNull().default("[]"),
    audienceKind: text("audience_kind").notNull().default("segments"),
    audienceQuery: text("audience_query"),
    templateId: text("template_id"),
    topicId: text("topic_id"),
    importRef: text("import_ref"),
    scheduledAt: integer("scheduled_at"),
    runSeq: integer("run_seq").notNull().default(0),
    cursor: text("cursor"),
    recipients: integer("recipients").notNull().default(0),
    error: text("error"),
    postalAddress: text("postal_address"),
    content: text("content"),
    rev: integer("rev").notNull().default(0),
    undo: text("undo"),
    sentHtml: text("sent_html"),
    sentText: text("sent_text"),
    section: text("section"),
    tags: text("tags").notNull().default("[]"),
    queued: integer("queued").notNull().default(0),
    sent: integer("sent").notNull().default(0),
    failed: integer("failed").notNull().default(0),
    suppressed: integer("suppressed").notNull().default(0),
    delivered: integer("delivered").notNull().default(0),
    opened: integer("opened").notNull().default(0),
    clicked: integer("clicked").notNull().default(0),
    bounced: integer("bounced").notNull().default(0),
    complained: integer("complained").notNull().default(0),
    unsubscribed: integer("unsubscribed").notNull().default(0),
    startedAt: integer("started_at"),
    finishedAt: integer("finished_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    archivedAt: integer("archived_at"),
  },
  (t) => [
    check("campaign_stream",sql`${t.stream} IN ('transactional', 'tracked', 'marketing')`),
    check("campaign_status", sql`${t.status} IN ('draft', 'scheduled', 'sending', 'paused', 'sent', 'cancelled')`),
    index("campaign_created").on(t.createdAt, t.id),
    uniqueIndex("campaign_import_ref").on(t.appId, t.importRef).where(sql`${t.importRef} IS NOT NULL`),
  ],
);

export const template = sqliteTable(
  "template",
  {
    id: text("id").primaryKey().$defaultFn(() => newId("tpl")),
    appId: text("app_id").notNull(),
    name: text("name").notNull(),
    event: text("event"),
    locale: text("locale").notNull().default("en"),
    subject: text("subject").notNull().default(""),
    intro: text("intro"),
    html: text("html").notNull().default(""),
    text: text("text").notNull().default(""),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    importRef: text("import_ref"),
    content: text("content"),
    draft: text("draft"),
    rev: integer("rev").notNull().default(0),
    publishedAt: integer("published_at"),
    publishedVersionId: text("published_version_id"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("template_app_event")
      .on(t.appId, t.event, t.locale)
      .where(sql`${t.event} IS NOT NULL`),
    uniqueIndex("template_import_ref").on(t.appId, t.importRef).where(sql`${t.importRef} IS NOT NULL`),
    index("template_app_created").on(t.appId, t.createdAt, t.id),
  ],
);

export const templateVersion = sqliteTable(
  "template_version",
  {
    id: text("id").primaryKey(),
    templateId: text("template_id").notNull(),
    reason: text("reason").notNull(),
    subject: text("subject").notNull(),
    html: text("html"),
    value: text("value"),
    createdBy: text("created_by").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("template_version_template").on(t.templateId, t.createdAt)],
);

export const automation = sqliteTable(
  "automation",
  {
    id: text("id").primaryKey().$defaultFn(() => newId("aut")),
    appId: text("app_id").notNull(),
    name: text("name").notNull(),
    segmentId: text("segment_id").notNull(),
    templateId: text("template_id").notNull(),
    fromEmail: text("from_email").notNull(),
    topicId: text("topic_id"),
    delayHours: integer("delay_hours").notNull(),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    check("automation_delay", sql`${t.delayHours} BETWEEN 0 AND 720`),
    index("automation_segment").on(t.segmentId),
  ],
);

export const automationRun = sqliteTable(
  "automation_run",
  {
    automationId: text("automation_id").notNull(),
    email: text("email").notNull(),
    dueAt: integer("due_at").notNull(),
    status: text("status").notNull().default("pending"),
    messageId: text("message_id"),
    error: text("error"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.automationId, t.email] }),
    check("automation_run_status", sql`${t.status} IN ('pending', 'sent', 'skipped')`),
    index("automation_run_due").on(t.status, t.dueAt),
  ],
);

export const audienceHook = sqliteTable(
  "audience_hook",
  {
    appId: text("app_id").primaryKey().notNull(),
    kind: text("kind").notNull(),
    url: text("url"),
    binding: text("binding"),
    secretEnc: text("secret_enc"),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [check("audience_hook_kind", sql`${t.kind} IN ('https', 'binding')`)],
);

export const waContact = sqliteTable(
  "wa_contact",
  {
    id: text("id").primaryKey().$defaultFn(() => newId("wac")),
    accountId: text("account_id").notNull(),
    phone: text("phone"),
    // Meta's business-scoped user ID. A customer with a username may have no visible phone, and a new phone brings a new BSUID.
    bsuid: text("bsuid"),
    username: text("username"),
    profileName: text("profile_name"),
    // The person in Audience, the phone that link was made for, and whether their WhatsApp name was offered to it.
    contactId: text("contact_id"),
    linkedPhone: text("linked_phone"),
    nameUsed: integer("name_used", { mode: "boolean" }).notNull().default(false),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    check("wa_contact_identity", sql`${t.phone} IS NOT NULL OR ${t.bsuid} IS NOT NULL`),
    uniqueIndex("wa_contact_phone").on(t.accountId, t.phone).where(sql`${t.phone} IS NOT NULL`),
    uniqueIndex("wa_contact_bsuid").on(t.accountId, t.bsuid).where(sql`${t.bsuid} IS NOT NULL`),
    index("wa_contact_person").on(t.contactId),
    index("wa_contact_unlinked")
      .on(t.createdAt)
      .where(sql`${t.contactId} IS NULL OR ${t.phone} IS NOT ${t.linkedPhone} OR (${t.profileName} IS NOT NULL AND ${t.nameUsed} = 0)`),
  ],
);

export const waConversation = sqliteTable(
  "wa_conversation",
  {
    id: text("id").primaryKey().$defaultFn(() => newId("wav")),
    contactId: text("contact_id").notNull(),
    numberId: text("number_id").notNull(),
    status: text("status").notNull(),
    // A Better Auth user. Checked against the number's access when shown, so losing access unassigns.
    assigneeId: text("assignee_id"),
    // Meta's time of the customer's newest message; free text is allowed for 24 hours after it.
    lastInboundAt: integer("last_inbound_at"),
    lastMessageAt: integer("last_message_at").notNull(),
    // 1 while it holds only campaign messages; the inbox leaves those out.
    quiet: integer("quiet").notNull().default(0),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    check("wa_conversation_status", sql`${t.status} IN ('open', 'solved')`),
    uniqueIndex("wa_conversation_unique").on(t.contactId, t.numberId),
    index("wa_conversation_list").on(t.numberId, t.status, t.lastMessageAt),
  ],
);

export const waMessage = sqliteTable(
  "wa_message",
  {
    id: text("id").primaryKey().$defaultFn(() => newId("wam")),
    conversationId: text("conversation_id").notNull(),
    numberId: text("number_id").notNull(),
    appId: text("app_id").notNull(),
    direction: text("direction").notNull(),
    type: text("type").notNull(),
    preview: text("preview"),
    payload: text("payload").notNull(),
    // The person who replied in the console; null for the API and for customers.
    sentBy: text("sent_by"),
    status: text("status").notNull(),
    metaMessageId: text("meta_message_id"),
    idempotencyKey: text("idempotency_key"),
    error: text("error"),
    attempts: integer("attempts").notNull().default(0),
    claimedUntil: integer("claimed_until"),
    notBefore: integer("not_before"),
    retryUntil: integer("retry_until"),
    // A login code, encrypted. Gone once the message is sent or given up.
    codeEnc: text("code_enc"),
    campaignId: text("campaign_id"),
    // The Relay contact it was for: one message per person and campaign, even after two chats merge.
    campaignPerson: text("campaign_person"),
    // When it happened: Meta's time for incoming messages, Relay's for outgoing ones.
    occurredAt: integer("occurred_at").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    check("wa_message_direction", sql`${t.direction} IN ('out', 'in')`),
    check("wa_message_status", sql`${t.status} IN ('queued', 'sent', 'delivered', 'read', 'failed', 'unknown', 'received')`),
    uniqueIndex("wa_message_idempotency").on(t.appId, t.idempotencyKey).where(sql`${t.idempotencyKey} IS NOT NULL`),
    uniqueIndex("wa_message_meta").on(t.numberId, t.metaMessageId).where(sql`${t.metaMessageId} IS NOT NULL`),
    index("wa_message_conversation").on(t.conversationId, t.occurredAt, t.id),
    index("wa_message_status").on(t.status, t.updatedAt),
    uniqueIndex("wa_message_campaign_person").on(t.campaignId, t.campaignPerson).where(sql`${t.campaignId} IS NOT NULL`),
    index("wa_message_campaign_status").on(t.campaignId, t.status).where(sql`${t.campaignId} IS NOT NULL`),
    index("wa_message_template_sent").on(t.createdAt).where(sql`${t.direction} = 'out' AND ${t.type} = 'template'`),
  ],
);

export const waCampaign = sqliteTable(
  "wa_campaign",
  {
    id: text("id").primaryKey(),
    appId: text("app_id").notNull(),
    accountId: text("account_id").notNull(),
    numberId: text("number_id").notNull(),
    name: text("name").notNull(),
    templateName: text("template_name").notNull(),
    templateLanguage: text("template_language").notNull(),
    valuesJson: text("values_json").notNull(),
    // The header's file at Meta, uploaded once.
    metaMediaId: text("meta_media_id"),
    preview: text("preview").notNull(),
    segmentIds: text("segment_ids").notNull(),
    status: text("status").notNull(),
    // Each resume starts a new run, and an older run stops itself.
    runSeq: integer("run_seq").notNull(),
    cursor: text("cursor"),
    waiting: integer("waiting").notNull().default(0),
    error: text("error"),
    createdBy: text("created_by").notNull(),
    scheduledAt: integer("scheduled_at").notNull(),
    startedAt: integer("started_at"),
    finishedAt: integer("finished_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    check("wa_campaign_status", sql`${t.status} IN ('scheduled', 'sending', 'paused', 'sent', 'cancelled')`),
    index("wa_campaign_created").on(t.createdAt, t.id),
  ],
);

export const waMessageEvent = sqliteTable(
  "wa_message_event",
  {
    messageId: text("message_id").notNull(),
    status: text("status").notNull(),
    error: text("error"),
    occurredAt: integer("occurred_at").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.status] })],
);

// The file of a message. Meta deletes its copy after 7 days, so Relay keeps its own.
export const waMedia = sqliteTable(
  "wa_media",
  {
    messageId: text("message_id").primaryKey(),
    // Null for a file Relay sent.
    metaMediaId: text("meta_media_id"),
    kind: text("kind").notNull(),
    contentType: text("content_type").notNull(),
    filename: text("filename"),
    status: text("status").notNull(),
    r2Key: text("r2_key"),
    size: integer("size"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [check("wa_media_status", sql`${t.status} IN ('pending', 'ready', 'failed')`), index("wa_media_key").on(t.r2Key)],
);

// A file waiting to be sent. Messages keep its key, so the row can go once it is old.
export const waUpload = sqliteTable(
  "wa_upload",
  {
    id: text("id").primaryKey(),
    appId: text("app_id").notNull(),
    kind: text("kind").notNull(),
    contentType: text("content_type").notNull(),
    filename: text("filename"),
    size: integer("size").notNull(),
    r2Key: text("r2_key").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("wa_upload_created").on(t.createdAt)],
);

// A copy of Meta's list, replaced on every sync. The ID is Meta's.
export const waTemplate = sqliteTable(
  "wa_template",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    name: text("name").notNull(),
    language: text("language").notNull(),
    category: text("category").notNull(),
    status: text("status").notNull(),
    reason: text("reason"),
    components: text("components").notNull(),
    syncedAt: integer("synced_at").notNull(),
  },
  (t) => [index("wa_template_name").on(t.accountId, t.name, t.language)],
);

// Private to the team: never sent to the customer or to client webhooks.
export const waNote = sqliteTable(
  "wa_note",
  {
    id: text("id").primaryKey().$defaultFn(() => newId("wno")),
    conversationId: text("conversation_id").notNull(),
    userId: text("user_id").notNull(),
    body: text("body").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("wa_note_conversation").on(t.conversationId, t.createdAt)],
);

export const waRead = sqliteTable(
  "wa_read",
  {
    conversationId: text("conversation_id").notNull(),
    userId: text("user_id").notNull(),
    readAt: integer("read_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.conversationId, t.userId] })],
);

// Keyed by a keyed hash of the phone or BSUID, so a STOP outlives the deletion of the customer.
export const waOptout = sqliteTable("wa_optout", {
  identityHash: text("identity_hash").primaryKey(),
  source: text("source").notNull(),
  createdAt: integer("created_at").notNull(),
}, (t) => [check("wa_optout_source", sql`${t.source} IN ('customer', 'team')`)]);
