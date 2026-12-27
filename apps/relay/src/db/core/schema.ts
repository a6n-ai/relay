import { sql } from "drizzle-orm";
import { check, index, integer, uniqueIndex, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { SesRegion } from "../../shared/regions";
import { createdAt, flag, id, timestamp, updatedAt } from "../columns";

// workspaceId and appId point at relay-security and are checked in code: D1 cannot foreign-key across databases.
export const workspaceProfile = sqliteTable("workspace_profile", {
  workspaceId: text("workspace_id").primaryKey(),
  mailingCountry: text("mailing_country").notNull().default("CA"),
  physicalAddress: text("physical_address"),
  monthlyMessageQuota: integer("monthly_message_quota").notNull().default(10000),
  // 0 is unlimited, like the monthly quota. A new workspace starts at the default; a row that existed before the column is unlimited.
  dailyMessageQuota: integer("daily_message_quota").notNull().default(500),
  invitesPerDay: integer("invites_per_day"),
  selfServe: flag("self_serve").notNull().default(false),
  adminsReadPersonal: flag("admins_read_personal").notNull().default(true),
  defaultSesRegion: text("default_ses_region").notNull().default("ap-south-1"),
  // The AWS sending tenant this workspace uses in each region, made and named by Relay. A region with none shares the account's reputation.
  sesTenants: text("ses_tenants", { mode: "json" }).$type<Partial<Record<SesRegion, string>>>(),
  sendingPaused: flag("sending_paused").notNull().default(false),
  doSchemaVersion: integer("do_schema_version").notNull().default(0),
  doMigrateError: text("do_migrate_error"),
  createdBy: text("created_by"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const sendingDomain = sqliteTable("sending_domain", {
  id: id("dom"),
  workspaceId: text("workspace_id").notNull(),
  domain: text("domain").notNull().unique(),
  sesRegion: text("ses_region").notNull(),
  status: text("status", { enum: ["pending", "verified", "failed"] }).notNull().default("pending"),
  dkimStatus: text("dkim_status").notNull().default("pending"),
  // Only a row whose SES identity Relay itself created may be released with it; seeded and adopted rows never are.
  createdByRelay: flag("created_by_relay").notNull().default(false),
  // Set the first time SES reports it verified and kept for good: a later DNS blip never makes the row releasable.
  verifiedAt: timestamp("verified_at"),
  // A protected domain carries live mail (login codes, a workspace's own sending): no release, sweep or plain delete touches it.
  protected: flag("protected").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const address = sqliteTable("address", {
  id: id("adr"),
  workspaceId: text("workspace_id").notNull(),
  appId: text("app_id").notNull(),
  email: text("email").notNull().unique(),
  kind: text("kind", { enum: ["inbox", "sender", "both", "personal"] }).notNull(),
  displayName: text("display_name"),
  replyTo: text("reply_to"),
  canSend: flag("can_send").notNull().default(false),
  ownerUserId: text("owner_user_id"),
  closedAt: timestamp("closed_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  check("address_email_lower", sql`${t.email} = lower(trim(${t.email}))`),
  uniqueIndex("address_owner_user").on(t.workspaceId, t.ownerUserId).where(sql`${t.ownerUserId} IS NOT NULL`),
]);

// Bytes of mail a workspace had stored when the nightly sweep measured it. The average over a month is what it is billed for.
export const storageDaily = sqliteTable(
  "storage_daily",
  {
    workspaceId: text("workspace_id").notNull(),
    day: text("day").notNull(),
    bytes: integer("bytes").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.day] })],
);

export const usageDaily = sqliteTable(
  "usage_daily",
  {
    workspaceId: text("workspace_id").notNull(),
    day: text("day").notNull(),
    sent: integer("sent").notNull().default(0),
    delivered: integer("delivered").notNull().default(0),
    bounced: integer("bounced").notNull().default(0),
    inbound: integer("inbound").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.day] })],
);

export const ACCESS_STATUSES = ["pending", "approved", "declined"] as const;
export type AccessStatus = (typeof ACCESS_STATUSES)[number];

// A request from the public site. One row per email: asking again while pending changes nothing.
export const accessRequest = sqliteTable("access_request", {
  id: id("req"),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  company: text("company").notNull(),
  country: text("country").notNull(),
  useCase: text("use_case").notNull(),
  // Salted hash of the requester's address, so one address cannot fill the queue; the address itself is never stored.
  ipHash: text("ip_hash"),
  status: text("status", { enum: ACCESS_STATUSES }).notNull().default("pending"),
  decidedBy: text("decided_by"),
  decidedAt: timestamp("decided_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [check("access_request_email_lower", sql`${t.email} = lower(trim(${t.email}))`)]);

// A queue message that used up its retries. queueMessageId is unique, so a redelivery adds no second row.
export const deadLetter = sqliteTable("dead_letter", {
  id: id("dlq"),
  queueMessageId: text("queue_message_id").notNull().unique(),
  queue: text("queue").notNull(),
  workspaceId: text("workspace_id"),
  reference: text("reference"),
  body: text("body").notNull(),
  createdAt: createdAt(),
});

// A client's own Meta app. Its webhooks come to an address of their own, signed with its own secret.
export const whatsappMetaApp = sqliteTable("whatsapp_meta_app", {
  id: id("wma"),
  workspaceId: text("workspace_id").notNull(),
  metaAppId: text("meta_app_id").notNull().unique(),
  secretEnc: text("secret_enc").notNull(),
  verifyToken: text("verify_token").notNull(),
  // When Meta last confirmed the webhook address.
  verifiedAt: timestamp("verified_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// tokenEnc is encrypted under WHATSAPP_TOKEN_KEY and opened only to call Meta. It is empty once disconnected.
export const whatsappAccount = sqliteTable("whatsapp_account", {
  id: id("waa"),
  workspaceId: text("workspace_id").notNull(),
  wabaId: text("waba_id").notNull().unique(),
  tokenEnc: text("token_enc").notNull(),
  // Null when connected through Relay's Meta app.
  metaAppRef: text("meta_app_ref").references(() => whatsappMetaApp.id),
  name: text("name").notNull().default(""),
  tokenExpiresAt: timestamp("token_expires_at"),
  status: text("status", { enum: ["connected", "disconnected"] }).notNull().default("connected"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const whatsappNumber = sqliteTable("whatsapp_number", {
  id: id("wan"),
  accountId: text("account_id").notNull().references(() => whatsappAccount.id),
  workspaceId: text("workspace_id").notNull(),
  appId: text("app_id").notNull(),
  phoneNumberId: text("phone_number_id").notNull().unique(),
  phone: text("phone").notNull(),
  status: text("status", { enum: ["active", "disabled"] }).notNull().default("active"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("whatsapp_number_workspace").on(t.workspaceId)]);
