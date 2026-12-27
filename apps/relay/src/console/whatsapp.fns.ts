import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { orMissing, read, run } from "./guard";
import { READ, WRITE } from "./needs";
import { validate } from "./schemas";
import { id } from "../services/schemas";
import {
  addWhatsAppNote,
  assignWhatsApp,
  getWhatsAppConversation,
  listWhatsAppConversations,
  markWhatsAppRead,
  replyWhatsApp,
  setWhatsAppStatus,
} from "../services/whatsapp-inbox";
import { WHATSAPP_CAPTION_MAX, WHATSAPP_TABS, WHATSAPP_TEXT_MAX } from "../shared/whatsapp";

const text = z.string().trim().min(1).max(WHATSAPP_TEXT_MAX);

export const fetchWhatsAppList = createServerFn({ method: "GET" })
  .validator(validate(z.object({ tab: z.enum(WHATSAPP_TABS).default("open"), numberId: id.optional(), cursor: z.string().max(100).optional() })))
  .handler(({ data }) => read(READ("whatsapp", "read"), orMissing((p) => listWhatsAppConversations(env, p, data))));

export const fetchWhatsAppConversation = createServerFn({ method: "GET" })
  .validator(validate(z.object({ conversationId: id })))
  .handler(({ data }) =>
    read(
      READ("whatsapp", "read"),
      orMissing(async (p) => ({ conversation: await getWhatsAppConversation(env, p, data.conversationId) })),
    ),
  );

const replyContent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), body: text }),
  z.object({ type: z.enum(["image", "video", "audio", "document", "sticker"]), mediaId: id, caption: z.string().trim().min(1).max(WHATSAPP_CAPTION_MAX).optional() }),
  z.object({ type: z.literal("reaction"), messageId: id, emoji: z.string().max(32) }),
  z.object({ type: z.literal("again"), messageId: id }),
]);

export type ReplyContent = z.input<typeof replyContent>;

export const replyWhatsAppFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ conversationId: id, content: replyContent, replyTo: id.optional(), idempotencyKey: z.string().min(8).max(64) })))
  .handler(({ data }) => run(WRITE("whatsapp", "send"), (p) => replyWhatsApp(env, p, data)));

export const addWhatsAppNoteFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ conversationId: id, text })))
  .handler(({ data }) => run(WRITE("whatsapp", "send"), (p) => addWhatsAppNote(env, p, data.conversationId, data.text)));

export const setWhatsAppStatusFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ conversationId: id, status: z.enum(["open", "solved"]) })))
  .handler(({ data }) => run(WRITE("whatsapp", "send"), (p) => setWhatsAppStatus(env, p, data.conversationId, data.status)));

export const assignWhatsAppFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ conversationId: id, userId: id.nullable() })))
  .handler(({ data }) => run(WRITE("whatsapp", "send"), (p) => assignWhatsApp(env, p, data.conversationId, data.userId)));

export const markWhatsAppReadFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ conversationId: id, readTo: z.number().int().positive().nullable() })))
  .handler(({ data }) => run(WRITE("whatsapp", "read"), (p) => markWhatsAppRead(env, p, data.conversationId, data.readTo)));
