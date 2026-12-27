import { setResponseStatus } from "@tanstack/react-start/server";
import { z } from "zod";
import { id, name } from "../services/schemas";
import { recordFailure } from "../core/log";
import { AUTOMATION_DELAY_MAX, NAME_MAX, TOPIC_DESCRIPTION_MAX } from "../shared/limits";
import { emailSchema, idSchema, slugSchema } from "../shared/schemas";
import { CUSTOM_ROLE_NAME, isHiddenRole, ORG_ROLES } from "../shared/roles";
import { ORG_PERMISSIONS, type Resource } from "../shared/permissions";

// Only .validator() calls use these. Top-level zod consts in .fns.ts survive the client compile and pull zod into the entry chunk.
// A failed parse is a 400 with a fixed message; the issue JSON would otherwise reach the form as a raw 500.
export const validate =
  <T extends z.ZodType>(schema: T) =>
  (raw: unknown): z.output<T> => {
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      setResponseStatus(400);
      // Field paths and issue codes only: the submitted values stay out of the log.
      const where = parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}:${i.code}`).join(", ");
      throw recordFailure(new Error("invalid input"), 400, new Error(`invalid input at ${where}`));
    }
    return parsed.data;
  };

export const slug = slugSchema;
export const appId = idSchema;
export const displayName = z.string().trim().max(NAME_MAX).optional();
export const requiredName = z.string().trim().min(1).max(NAME_MAX);
export const replyTo = emailSchema.nullable().optional();
// A built-in role or a custom role name; Better Auth refuses a custom name that does not exist.
export const role = z.union([z.enum(ORG_ROLES), z.lazy(() => roleName)]);
const plainInvite = z.object({ kind: z.literal("plain"), email: emailSchema, role });
const mailboxInvite = z.object({ kind: z.literal("mailbox"), name, recoveryEmail: emailSchema, mailbox: emailSchema, appId, role });
// A body without `kind` is a plain invite, the shape callers sent before mailbox invites.
export const inviteInput = z.preprocess(
  (v) => (v && typeof v === "object" && !("kind" in v) ? { ...v, kind: "plain" } : v),
  z.discriminatedUnion("kind", [plainInvite, mailboxInvite]),
);
export const postalAddress = z.string().trim().min(1).max(300);
export const automationInput = z.object({
  name,
  segmentId: id,
  templateId: id,
  fromEmail: emailSchema,
  topicId: id.nullable().optional(),
  delayHours: z.number().int().min(0).max(AUTOMATION_DELAY_MAX),
});
export const automationPatch = automationInput.omit({ segmentId: true }).partial();
export const topicInput = z.object({
  name,
  description: z.string().trim().max(TOPIC_DESCRIPTION_MAX),
  defaultOn: z.boolean(),
  isPublic: z.boolean(),
});
export const topicPatch = topicInput.omit({ defaultOn: true }).partial();

const RESERVED = new Set<string>(ORG_ROLES);
export const roleName = z
  .string()
  .trim()
  .toLowerCase()
  .regex(CUSTOM_ROLE_NAME)
  .refine((n) => !RESERVED.has(n) && !isHiddenRole(n));

// Only resources and actions in the permission table; at least one action.
export const statements = z
  .record(z.string(), z.array(z.string()).max(20))
  .refine((s) => Object.entries(s).every(([r, a]) => Object.hasOwn(ORG_PERMISSIONS, r) && a.every((x) => Object.hasOwn(ORG_PERMISSIONS[r as Resource], x))))
  .transform((s) => Object.fromEntries(Object.entries(s).filter(([, a]) => a.length > 0).map(([r, a]) => [r, [...new Set(a)]])));
export const roleInput = z.object({ name: roleName, statements: statements.refine((s) => Object.keys(s).length > 0) });
