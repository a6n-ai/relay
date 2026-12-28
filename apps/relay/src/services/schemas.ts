import type { EditorContent } from "@foundry/editor/content";
import { z } from "zod";
import { decodeCursor } from "../core/cursor";
import { RelayError } from "../shared/errors";
import { AUDIENCE_QUERY_MAX, BODY_MAX, CONSENT_NOTE_MAX, EMAIL_MAX, LABEL_MAX, MEMBER_SEARCH_MAX, MEMBERS_IMPORT_MAX, MEMBERS_REPLACE_MAX, NAME_MAX, TAGS_MAX, TEMPLATE_NAME_MAX } from "../shared/limits";
import { MESSAGE_STATUSES } from "../shared/mail";
import { CAMPAIGN_STATUSES } from "../shared/views";
import { emailSchema, idSchema, memberInput, subjectSchema, typedPhoneSchema } from "../shared/schemas";

export { webhookInputSchema, webhookPatchSchema } from "../core/webhooks";

// The public API and the RPC share these with the console, so they live below both.
export const id = idSchema;
export const name = z.string().trim().min(1).max(NAME_MAX);
export const consentSource = z.enum(["purchase", "express_optin", "event_signup", "import_other"]);
export const segmentInput = z.object({ name, consentSource, consentNote: z.string().trim().max(CONSENT_NOTE_MAX).optional() });
export const segmentPatch = segmentInput.partial();
export const campaignPatch = z.object({
  name: name.optional(),
  fromEmail: emailSchema.nullable().optional(),
  subject: subjectSchema.optional(),
  html: z.string().max(BODY_MAX).optional(),
  text: z.string().max(BODY_MAX).optional(),
  segmentIds: z.array(id).max(50).optional(),
  audienceKind: z.enum(["segments", "hook"]).optional(),
  audienceQuery: z.string().max(AUDIENCE_QUERY_MAX).nullable().optional(),
  topicId: id.nullable().optional(),
  section: z.string().trim().max(LABEL_MAX).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(LABEL_MAX)).max(TAGS_MAX).optional(),
});
const optionalName = z.string().trim().max(NAME_MAX).nullable().overwrite((s) => s || null);
export const contactInput = z.object({
  email: emailSchema.nullable(),
  phone: typedPhoneSchema.nullable(),
  firstName: optionalName,
  lastName: optionalName,
  section: z.string().trim().max(LABEL_MAX).nullable(),
  tags: z.array(z.string().trim().min(1).max(LABEL_MAX)).max(TAGS_MAX),
});
export const templateInput = z.object({
  name: z.string().trim().min(1).max(TEMPLATE_NAME_MAX),
  event: z.string().trim().min(1).max(NAME_MAX).nullable().optional(),
  locale: z.string().trim().min(2).max(35).optional(),
  subject: subjectSchema.optional(),
  intro: z.string().max(2000).nullable().optional(),
  html: z.string().max(BODY_MAX).optional(),
  text: z.string().max(BODY_MAX).optional(),
  enabled: z.boolean().optional(),
});
export const templatePatch = templateInput.partial();
// The editor Worker checks the content itself; this only makes sure there is an object to check.
export const emailValue = z.object({
  subject: subjectSchema,
  previewText: z.string().max(500),
  // Unfinished typing still saves. Publishing and scheduling refuse one that is not an address.
  replyTo: z.string().trim().max(EMAIL_MAX).optional(),
  content: z.custom<EditorContent>((v) => typeof v === "object" && v !== null),
});
export const campaignCreateInput = z.object({
  name,
  templateId: idSchema.optional(),
  audienceKind: z.enum(["segments", "hook"]).optional(),
  audienceQuery: z.string().max(AUDIENCE_QUERY_MAX).nullable().optional(),
});
export const membersReplaceInput = z.object({ rows: z.array(memberInput).max(MEMBERS_REPLACE_MAX) });
export const memberSearch = z.string().max(MEMBER_SEARCH_MAX).optional();
export const membersImportInput = z.object({ rows: z.array(memberInput).max(MEMBERS_IMPORT_MAX) });

// The HTTP segment routes answer a bad cursor as invalid input; the services behind them (and so RPC) answer invalid cursor.
export function cursorParam(request: Request): string | undefined {
  const cursor = new URL(request.url).searchParams.get("cursor") ?? undefined;
  if (cursor !== undefined && !decodeCursor(cursor)) throw new RelayError("invalid input");
  return cursor;
}

export const campaignListInput = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(CAMPAIGN_STATUSES).optional(),
});

export const messageListInput = z.object({ status: z.enum(MESSAGE_STATUSES).optional(), email: z.string().max(254).optional() });

// Grants and origin are checked against the allowlist and the app's registered origins in mintSession.
export const sessionCreateInput = z.object({
  subject: z.object({ id: z.string().min(1).max(200), name: z.string().max(200).optional(), email: z.string().max(320).optional() }),
  grants: z.record(z.string(), z.array(z.string())),
  origin: z.string().max(300),
  ttlSeconds: z.number().int().optional(),
});

/** A save from the email editor. "rev" is the copy it started from, so an older one cannot replace newer work. */
export const campaignDraftInput = z.object({ rev: z.number().int().min(0), value: emailValue, keep: z.enum(["session", "conversion"]).optional() });
