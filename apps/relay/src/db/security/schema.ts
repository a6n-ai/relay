import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { createdAt, flag, id, timestamp, updatedAt } from "../columns";

export const user = sqliteTable("user", {
  id: id("usr"),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: flag("email_verified").notNull().default(false),
  image: text("image"),
  role: text("role", { enum: ["user", "admin"] }).notNull().default("user"),
  banned: flag("banned").notNull().default(false),
  banReason: text("ban_reason"),
  banExpires: timestamp("ban_expires"),
  recoveryEmail: text("recovery_email"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = sqliteTable("session", {
  id: id("ses"),
  expiresAt: timestamp("expires_at").notNull(),
  token: text("token").notNull().unique(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  activeOrganizationId: text("active_organization_id"),
  activeTeamId: text("active_team_id"),
  impersonatedBy: text("impersonated_by"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const account = sqliteTable("account", {
  id: id("acc"),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const verification = sqliteTable("verification", {
  id: id("vrf"),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const rateLimit = sqliteTable("rate_limit", {
  id: id("rtl"),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: integer("last_request").notNull(),
});

export const workspace = sqliteTable("workspace", {
  id: id("wsp"),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  logo: text("logo"),
  metadata: text("metadata"),
  status: text("status", { enum: ["active", "suspended"] }).notNull().default("active"),
  suspendedAt: timestamp("suspended_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const member = sqliteTable("member", {
  id: id("mbr"),
  organizationId: text("organization_id").notNull().references(() => workspace.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  role: text("role").notNull().default("member"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const invitation = sqliteTable("invitation", {
  id: id("inv"),
  organizationId: text("organization_id").notNull().references(() => workspace.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  role: text("role"),
  teamId: text("team_id"),
  recoveryEmail: text("recovery_email"),
  mailboxName: text("mailbox_name"),
  appId: text("app_id"),
  status: text("status").notNull().default("pending"),
  expiresAt: timestamp("expires_at").notNull(),
  inviterId: text("inviter_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const team = sqliteTable("team", {
  id: id("tea"),
  name: text("name").notNull(),
  organizationId: text("organization_id").notNull().references(() => workspace.id, { onDelete: "cascade" }),
  memberCount: integer("member_count").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const teamMember = sqliteTable("team_member", {
  id: id("tmm"),
  teamId: text("team_id").notNull().references(() => team.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  membershipKey: text("membership_key").unique(),
  createdAt: createdAt(),
});

// Better Auth dynamic access control: a workspace's custom roles, and each member's hidden x-<memberId> extras role.
export const organizationRole = sqliteTable(
  "organization_role",
  {
    id: id("rol"),
    organizationId: text("organization_id").notNull().references(() => workspace.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    permission: text("permission").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("organization_role_org_role").on(t.organizationId, t.role)],
);

export const app = sqliteTable(
  "app",
  {
    id: id("app"),
    workspaceId: text("workspace_id").notNull().references(() => workspace.id),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    // Ids of relay-core address rows: no cross-database FK, so addresses.ts clears them on delete.
    defaultTransactionalAddressId: text("default_transactional_address_id"),
    defaultMarketingAddressId: text("default_marketing_address_id"),
    // JSON array of https origins allowed to embed this app's staff screens.
    embedOrigins: text("embed_origins").notNull().default("[]"),
    // Set while the app is archived: its keys are off, its addresses cannot send, and pickers hide it.
    archivedAt: timestamp("archived_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("app_workspace_slug").on(t.workspaceId, t.slug)],
);

// Columns are the @better-auth/api-key 1.7.18 model "apikey". referenceId is the owning workspace; metadata holds { appId }.
export const apiKey = sqliteTable(
  "apikey",
  {
    id: id("key"),
    configId: text("config_id").notNull().default("default"),
    name: text("name"),
    start: text("start"),
    prefix: text("prefix"),
    key: text("key").notNull(),
    referenceId: text("reference_id").notNull().references(() => workspace.id),
    refillInterval: integer("refill_interval"),
    refillAmount: integer("refill_amount"),
    lastRefillAt: timestamp("last_refill_at"),
    enabled: flag("enabled").notNull().default(true),
    rateLimitEnabled: flag("rate_limit_enabled").notNull().default(false),
    rateLimitTimeWindow: integer("rate_limit_time_window"),
    rateLimitMax: integer("rate_limit_max"),
    requestCount: integer("request_count").notNull().default(0),
    remaining: integer("remaining"),
    lastRequest: timestamp("last_request"),
    expiresAt: timestamp("expires_at"),
    permissions: text("permissions"),
    metadata: text("metadata"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("apikey_key").on(t.key), index("apikey_reference").on(t.referenceId)],
);

// A short-lived browser token minted by an app server. Only the SHA-256 of the token is stored; the key cascade ends the token with its key.
export const embedSession = sqliteTable(
  "embed_session",
  {
    id: id("ems"),
    tokenHash: text("token_hash").notNull(),
    keyId: text("key_id").notNull().references(() => apiKey.id, { onDelete: "cascade" }),
    workspaceId: text("workspace_id").notNull(),
    appId: text("app_id").notNull(),
    subjectId: text("subject_id").notNull(),
    subjectName: text("subject_name"),
    grants: text("grants").notNull(),
    origin: text("origin").notNull(),
    expiresAt: integer("expires_at").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [uniqueIndex("embed_session_token_hash").on(t.tokenHash), index("embed_session_expires").on(t.expiresAt)],
);

// addressId is checked in code against relay-core: D1 cannot foreign-key across databases.
export const addressGrant = sqliteTable(
  "address_grant",
  {
    id: id("grt"),
    workspaceId: text("workspace_id").notNull().references(() => workspace.id),
    addressId: text("address_id").notNull(),
    memberId: text("member_id").references(() => member.id, { onDelete: "cascade" }),
    teamId: text("team_id").references(() => team.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [
    check("address_grant_one_target", sql`(${t.memberId} IS NULL) <> (${t.teamId} IS NULL)`),
    uniqueIndex("address_grant_member_unique").on(t.addressId, t.memberId).where(sql`${t.memberId} IS NOT NULL`),
    uniqueIndex("address_grant_team_unique").on(t.addressId, t.teamId).where(sql`${t.teamId} IS NOT NULL`),
  ],
);

// A WhatsApp number (relay-core whatsapp_number) shared with a member or a team, as address_grant shares a mailbox.
export const numberGrant = sqliteTable(
  "number_grant",
  {
    id: id("ngr"),
    workspaceId: text("workspace_id").notNull().references(() => workspace.id),
    numberId: text("number_id").notNull(),
    memberId: text("member_id").references(() => member.id, { onDelete: "cascade" }),
    teamId: text("team_id").references(() => team.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [
    check("number_grant_one_target", sql`(${t.memberId} IS NULL) <> (${t.teamId} IS NULL)`),
    uniqueIndex("number_grant_member_unique").on(t.numberId, t.memberId).where(sql`${t.memberId} IS NOT NULL`),
    uniqueIndex("number_grant_team_unique").on(t.numberId, t.teamId).where(sql`${t.teamId} IS NOT NULL`),
  ],
);

// Never store OTPs, tokens or key secrets in data.
export const securityAudit = sqliteTable("security_audit", {
  id: id("sau"),
  actorUserId: text("actor_user_id"),
  workspaceId: text("workspace_id"),
  action: text("action").notNull(),
  target: text("target"),
  ip: text("ip"),
  userAgent: text("user_agent"),
  data: text("data"),
  createdAt: createdAt(),
});

// The tables below belong to Better Auth's OAuth provider, which lets AI clients act for a signed-in person.
// The adapter stores lists and JSON values as JSON text.
export const jwks = sqliteTable("jwks", {
  id: id("jwk"),
  publicKey: text("public_key").notNull(),
  // Encrypted with BETTER_AUTH_SECRET by the JWT plugin.
  privateKey: text("private_key").notNull(),
  alg: text("alg"),
  crv: text("crv"),
  expiresAt: timestamp("expires_at"),
  createdAt: createdAt(),
});

export const oauthClient = sqliteTable(
  "oauth_client",
  {
    id: id("oac"),
    clientId: text("client_id").notNull().unique(),
    clientSecret: text("client_secret"),
    clientDiscoveryId: text("client_discovery_id"),
    disabled: flag("disabled").default(false),
    skipConsent: flag("skip_consent"),
    enableEndSession: flag("enable_end_session"),
    subjectType: text("subject_type"),
    scopes: text("scopes"),
    clientCredentialsScopes: text("client_credentials_scopes"),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    name: text("name"),
    uri: text("uri"),
    icon: text("icon"),
    contacts: text("contacts"),
    tos: text("tos"),
    policy: text("policy"),
    softwareId: text("software_id"),
    softwareVersion: text("software_version"),
    softwareStatement: text("software_statement"),
    redirectUris: text("redirect_uris").notNull(),
    postLogoutRedirectUris: text("post_logout_redirect_uris"),
    backchannelLogoutUri: text("backchannel_logout_uri"),
    backchannelLogoutSessionRequired: flag("backchannel_logout_session_required"),
    tokenEndpointAuthMethod: text("token_endpoint_auth_method"),
    applicationType: text("application_type"),
    jwks: text("jwks"),
    jwksUri: text("jwks_uri"),
    grantTypes: text("grant_types"),
    responseTypes: text("response_types"),
    requirePKCE: flag("require_pkce"),
    dpopBoundAccessTokens: flag("dpop_bound_access_tokens").default(false),
    referenceId: text("reference_id"),
    metadata: text("metadata"),
    createdAt: timestamp("created_at"),
    updatedAt: timestamp("updated_at"),
  },
  (t) => [index("oauth_client_user").on(t.userId)],
);

export const oauthResource = sqliteTable("oauth_resource", {
  id: id("oar"),
  identifier: text("identifier").notNull().unique(),
  name: text("name").notNull(),
  accessTokenTtl: integer("access_token_ttl"),
  refreshTokenTtl: integer("refresh_token_ttl"),
  signingAlgorithm: text("signing_algorithm"),
  signingKeyId: text("signing_key_id"),
  allowedScopes: text("allowed_scopes"),
  customClaims: text("custom_claims"),
  dpopBoundAccessTokensRequired: flag("dpop_bound_access_tokens_required").default(false),
  disabled: flag("disabled").default(false),
  policyVersion: integer("policy_version").default(1),
  metadata: text("metadata"),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const oauthClientResource = sqliteTable(
  "oauth_client_resource",
  {
    id: id("ocr"),
    clientId: text("client_id").notNull().references(() => oauthClient.clientId, { onDelete: "cascade" }),
    resourceId: text("resource_id").notNull().references(() => oauthResource.identifier, { onDelete: "cascade" }),
    metadata: text("metadata"),
    createdAt: timestamp("created_at"),
  },
  (t) => [uniqueIndex("oauth_client_resource_pair").on(t.clientId, t.resourceId), index("oauth_client_resource_resource").on(t.resourceId)],
);

export const oauthRefreshToken = sqliteTable(
  "oauth_refresh_token",
  {
    id: id("ort"),
    token: text("token").notNull().unique(),
    clientId: text("client_id").notNull().references(() => oauthClient.clientId, { onDelete: "cascade" }),
    sessionId: text("session_id").references(() => session.id, { onDelete: "set null" }),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: text("resources"),
    requestedUserInfoClaims: text("requested_user_info_claims"),
    scopes: text("scopes").notNull(),
    confirmation: text("confirmation"),
    revoked: timestamp("revoked"),
    rotatedAt: timestamp("rotated_at"),
    rotationReplayResponse: text("rotation_replay_response"),
    rotationReplayExpiresAt: timestamp("rotation_replay_expires_at"),
    authTime: timestamp("auth_time"),
    expiresAt: timestamp("expires_at"),
    createdAt: timestamp("created_at"),
  },
  (t) => [
    index("oauth_refresh_token_client").on(t.clientId),
    index("oauth_refresh_token_session").on(t.sessionId),
    index("oauth_refresh_token_user").on(t.userId),
    index("oauth_refresh_token_code").on(t.authorizationCodeId),
  ],
);

export const oauthAccessToken = sqliteTable(
  "oauth_access_token",
  {
    id: id("oat"),
    token: text("token").unique(),
    clientId: text("client_id").notNull().references(() => oauthClient.clientId, { onDelete: "cascade" }),
    sessionId: text("session_id").references(() => session.id, { onDelete: "set null" }),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: text("resources"),
    requestedUserInfoClaims: text("requested_user_info_claims"),
    refreshId: text("refresh_id").references(() => oauthRefreshToken.id, { onDelete: "cascade" }),
    scopes: text("scopes").notNull(),
    confirmation: text("confirmation"),
    revoked: timestamp("revoked"),
    expiresAt: timestamp("expires_at"),
    createdAt: timestamp("created_at"),
  },
  (t) => [
    index("oauth_access_token_client").on(t.clientId),
    index("oauth_access_token_session").on(t.sessionId),
    index("oauth_access_token_user").on(t.userId),
    index("oauth_access_token_code").on(t.authorizationCodeId),
    index("oauth_access_token_refresh").on(t.refreshId),
  ],
);

export const oauthConsent = sqliteTable(
  "oauth_consent",
  {
    id: id("ocn"),
    clientId: text("client_id").notNull().references(() => oauthClient.clientId, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    resources: text("resources"),
    requestedUserInfoClaims: text("requested_user_info_claims"),
    scopes: text("scopes").notNull(),
    createdAt: timestamp("created_at"),
    updatedAt: timestamp("updated_at"),
  },
  (t) => [index("oauth_consent_client").on(t.clientId), index("oauth_consent_user").on(t.userId)],
);

// One row per used client assertion, so a replayed one collides on the primary key.
export const oauthClientAssertion = sqliteTable(
  "oauth_client_assertion",
  { id: text("id").primaryKey(), expiresAt: timestamp("expires_at") },
  (t) => [index("oauth_client_assertion_expires").on(t.expiresAt)],
);
