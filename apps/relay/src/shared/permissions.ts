import type { OrgRole } from "./roles";

const OA = ["owner", "admin"] as const;
const OAM = ["owner", "admin", "member"] as const;
const OAB = ["owner", "admin", "billing"] as const;
const ALL = ["owner", "admin", "member", "billing"] as const;

// The one table: resource -> action -> workspace roles that hold it. auth/permissions.ts builds better-auth's roles from it.
export const ORG_PERMISSIONS = {
  organization: { update: OA, delete: ["owner"] },
  member: { create: OA, update: OA, delete: OA },
  invitation: { create: OA, cancel: OA },
  team: { create: OA, update: OA, delete: OA },
  ac: { create: OA, read: OAM, update: OA, delete: OA },
  tenant: { read: ALL, write: OA },
  sending: { read: OAM, write: OA },
  mailbox: { read: OAM, send: OAM, manage: OA },
  whatsapp: { read: OAM, send: OAM, manage: OA },
  campaign: { read: OAM, write: OA, send: OA },
  segment: { read: OAM, write: OA, import: OA },
  template: { read: OAM, write: OA },
  webhook: { read: OAM, write: OA, log_all: OA },
  log: { read: ALL },
  settings: { read: OAM, write: OA },
  workspace: { usage: OAB, limits: OAB },
  staff: { read: OAM },
} as const satisfies Record<string, Record<string, readonly OrgRole[]>>;

// What only the platform admin holds; no workspace role does.
export const PLATFORM_PERMISSIONS = {
  settings: ["read", "write"],
  audit: ["read"],
  tenant: ["read", "write"],
  message: ["read", "write"],
  sending: ["read", "write"],
  domain: ["delete_protected"],
} as const;

export type Resource = keyof typeof ORG_PERMISSIONS;
export type ActionOf<R extends Resource> = keyof (typeof ORG_PERMISSIONS)[R] & string;
export type Permission = { [R in Resource]?: readonly ActionOf<R>[] };

// One entry per role a member holds: resource -> granted actions. Built-ins come from ORG_PERMISSIONS, custom and x- roles from the database.
export type Statements = Record<string, readonly string[]>;
export type Grants = readonly Statements[];

export const builtInStatements = (role: OrgRole): Statements =>
  Object.fromEntries(
    Object.entries(ORG_PERMISSIONS as Record<string, Record<string, readonly OrgRole[]>>)
      .map(([resource, actions]) => [resource, Object.keys(actions).filter((a) => actions[a].includes(role))] as const)
      .filter(([, granted]) => granted.length > 0),
  );

export const grantsFor = (roles: readonly OrgRole[]): Grants => roles.map(builtInStatements);

const holdsAll = (s: Statements, need: Statements) => Object.entries(need).every(([r, actions]) => actions.every((a) => s[r]?.includes(a)));

// Better Auth's hasPermission rule: one role must hold the whole need. No better-auth import, so the client nav, useCan and the server guard answer alike.
/** Deleting a contact also deletes their mail and chats. */
export const DELETE_CONTACT = { segment: ["write"], mailbox: ["manage"], whatsapp: ["manage"] } satisfies Permission;

export const allows = (grants: Grants, need: Permission): boolean => grants.some((s) => holdsAll(s, need as Statements));

// Better Auth's rule for granting a role: each action alone must be held by some role the actor has.
export const canGrant = (grants: Grants, want: Statements): boolean =>
  Object.entries(want).every(([r, actions]) => actions.every((a) => grants.some((s) => s[r]?.includes(a))));

const RESOURCE_LABEL: Partial<Record<Resource, string>> = {
  organization: "Workspace",
  member: "Members",
  invitation: "Invites",
  team: "Teams",
  ac: "Roles",
  tenant: "Apps",
  sending: "Sending",
  mailbox: "Mailboxes",
  whatsapp: "WhatsApp",
  campaign: "Campaigns",
  segment: "Segments",
  template: "Templates",
  webhook: "Webhooks",
  log: "Message log",
  settings: "Settings",
  workspace: "Usage",
};

const actionLabel = (a: string) => (a === "log_all" ? "All logs" : a.charAt(0).toUpperCase() + a.slice(1));

// What the role and extras grids offer. staff is internal and never granted from the screen.
export const PERMISSION_GRID = (Object.keys(RESOURCE_LABEL) as Resource[]).map((resource) => ({
  resource,
  label: RESOURCE_LABEL[resource] as string,
  actions: Object.keys(ORG_PERMISSIONS[resource]).map((action) => ({ action, label: actionLabel(action) })),
}));
