import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { WhatsAppDraft } from "../core/whatsapp/meta";
import { coreDb } from "../db/core/client";
import { whatsappNumber } from "../db/core/schema";
import { clientFor } from "../do/client";
import type { Env } from "../env";
import { RelayError } from "../shared/errors";
import { phoneSchema as phone } from "../shared/schemas";
import { WHATSAPP_CAPTION_MAX, WHATSAPP_TEXT_MAX } from "../shared/whatsapp";
import { buttonsSchema, linkSchema, listSchema, locationRequestSchema } from "../shared/whatsapp-choices";
import { TEMPLATE_LIMITS } from "../shared/whatsapp-template";
import { sealLoginCode } from "./whatsapp-numbers";
import type { KeyPrincipal } from "./principal";

const common = {
  from: phone,
  to: phone.optional(),
  // Meta's business-scoped user ID: a country code, a dot, then letters and digits.
  recipient: z.string().regex(/^[A-Z]{2}\.[A-Za-z0-9.]{1,128}$/).optional(),
  idempotencyKey: z.string().min(1).max(255).optional(),
};

const mediaId = z.string().regex(/^wup_[\w-]{1,64}$/);
const messageId = z.string().regex(/^wam_[\w-]{1,64}$/);
const caption = z.string().trim().min(1).max(WHATSAPP_CAPTION_MAX).optional();
const replyable = { ...common, replyTo: messageId.optional() };
const label = (max: number) => z.string().trim().min(1).max(max);

export const whatsappSendSchema = z
  .discriminatedUnion("type", [
    z.object({ ...replyable, type: z.literal("text"), text: z.object({ body: label(WHATSAPP_TEXT_MAX) }) }),
    z.object({
      ...common,
      type: z.literal("template"),
      template: z.object({
        name: z.string().regex(/^[a-z0-9_]{1,512}$/),
        language: z.string().regex(/^[a-z]{2,3}(_[A-Z]{2})?$/),
        variables: z.array(z.string().min(1).max(1024)).max(50).default([]),
        header: z.union([z.object({ text: label(60) }), z.object({ mediaId })]).optional(),
        buttons: z.array(label(2000)).max(10).optional(),
        // Not a variable, so that Relay never keeps it.
        code: z.string().regex(new RegExp(`^[\\x21-\\x7e]{1,${TEMPLATE_LIMITS.code}}$`)).optional(),
      }),
    }),
    z.object({ ...replyable, type: z.literal("image"), image: z.object({ mediaId, caption }) }),
    z.object({ ...replyable, type: z.literal("video"), video: z.object({ mediaId, caption }) }),
    z.object({ ...replyable, type: z.literal("audio"), audio: z.object({ mediaId }) }),
    z.object({ ...replyable, type: z.literal("sticker"), sticker: z.object({ mediaId }) }),
    z.object({ ...replyable, type: z.literal("document"), document: z.object({ mediaId, caption, filename: label(200).optional() }) }),
    z.object({
      ...replyable,
      type: z.literal("location"),
      location: z.object({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        name: label(200).optional(),
        address: label(300).optional(),
      }),
    }),
    z.object({ ...replyable, type: z.literal("contacts"), contacts: z.array(z.object({ name: label(200), phones: z.array(phone).min(1).max(5) })).min(1).max(10) }),
    z.object({ ...replyable, type: z.literal("buttons"), buttons: buttonsSchema }),
    z.object({ ...replyable, type: z.literal("list"), list: listSchema }),
    z.object({ ...replyable, type: z.literal("link"), link: linkSchema }),
    z.object({ ...replyable, type: z.literal("location_request"), location_request: locationRequestSchema }),
    // An empty emoji takes the reaction back.
    z.object({ ...common, type: z.literal("reaction"), reaction: z.object({ messageId, emoji: z.string().max(32) }) }),
  ])
  .refine((v) => (v.to === undefined) !== (v.recipient === undefined), "give exactly one of to and recipient");

async function draftOf(env: Env, workspaceId: string, data: z.output<typeof whatsappSendSchema>): Promise<WhatsAppDraft> {
  switch (data.type) {
    case "text": return { type: "text", body: data.text.body };
    case "template": {
      const { code, ...template } = data.template;
      return { type: "template", ...template, codeEnc: code && (await sealLoginCode(env, workspaceId, code)) };
    }
    case "image": return { type: "image", ...data.image };
    case "video": return { type: "video", ...data.video };
    case "audio": return { type: "audio", ...data.audio };
    case "sticker": return { type: "sticker", ...data.sticker };
    case "document": return { type: "document", ...data.document };
    case "location": return { type: "location", ...data.location };
    case "buttons": return { type: "buttons", ...data.buttons };
    case "list": return { type: "list", ...data.list };
    case "link": return { type: "link", ...data.link };
    case "location_request": return { type: "location_request", ...data.location_request };
    case "reaction": return { type: "reaction", ...data.reaction };
    case "contacts": {
      // Meta wants the name twice: whole, and in at least one part.
      const contacts = data.contacts.map((c) => ({ name: { formatted_name: c.name, first_name: c.name }, phones: c.phones.map((n) => ({ phone: n })) }));
      return { type: "contacts", contacts };
    }
  }
}

export type WhatsAppSendInput = z.input<typeof whatsappSendSchema>;

export async function sendWhatsAppMessage(env: Env, p: KeyPrincipal, input: WhatsAppSendInput) {
  const data = whatsappSendSchema.parse(input);
  const [number] = await coreDb(env)
    .select({ id: whatsappNumber.id, accountId: whatsappNumber.accountId })
    .from(whatsappNumber)
    .where(
      and(
        eq(whatsappNumber.workspaceId, p.workspaceId),
        // A number belongs to one app: another app's key in the same workspace may not send from it.
        eq(whatsappNumber.appId, p.appId),
        eq(whatsappNumber.phone, data.from),
        eq(whatsappNumber.status, "active"),
      ),
    );
  if (!number) throw new RelayError("whatsapp_number_not_found");
  const { messageId, status, duplicate } = await clientFor(env, p.workspaceId).sendWhatsApp(p.workspaceId, {
    appId: p.appId,
    accountId: number.accountId,
    numberId: number.id,
    to: data.to,
    recipient: data.recipient,
    content: await draftOf(env, p.workspaceId, data),
    replyTo: "replyTo" in data ? data.replyTo : undefined,
    idempotencyKey: data.idempotencyKey,
  });
  return { messageId, status, duplicate };
}
