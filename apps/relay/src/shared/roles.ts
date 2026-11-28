export const ORG_ROLES = ["owner", "admin", "member", "billing"] as const;
export type OrgRole = (typeof ORG_ROLES)[number];
// Better Auth lowercases role names and member ids are mixed case, so the id is hex-encoded to keep one member's extras role unique.
export const hiddenRole = (memberId: string): string => `x-${[...memberId].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("")}`;
export const isHiddenRole = (name: string): boolean => name.startsWith("x-");
// Lowercase because Better Auth stores it so; no comma because member.role is a comma list.
export const CUSTOM_ROLE_NAME = /^[a-z0-9][a-z0-9 _-]{0,39}$/;

export const isOrgRole = (role: string): role is OrgRole => (ORG_ROLES as readonly string[]).includes(role);

export const ROLE_LABEL: Record<OrgRole, string> = { owner: "Owner", admin: "Admin", member: "Member", billing: "Billing" };

export const ROLE_HINT: Record<OrgRole, string> = {
  owner: "Full access, including ownership of the workspace.",
  admin: "Manage apps, sending, members and settings.",
  member: "View apps and campaigns, and use the mailbox.",
  billing: "View usage and limits.",
};
