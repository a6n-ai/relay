import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { orMissing, read, run } from "./guard";
import { READ, WRITE } from "./needs";
import { phoneSchema } from "../shared/schemas";
import { validate } from "./schemas";
import { id } from "../services/schemas";
import {
  addWhatsAppNote,
  assignWhatsApp,
  getWhatsAppConversation,
  listWhatsAppConversations,
  markWhatsAppRead,
  replyWhatsApp,
  setWhatsAppBlocked,
  setWhatsAppStatus,
  findWhatsAppPeople,
  startWhatsAppChat,
} from "../services/whatsapp-inbox";
import {
  createWhatsAppTemplate, deleteWhatsAppTemplate, listWhatsAppTemplates, refreshWhatsAppTemplates, templateCreateSchema,
} from "../services/whatsapp-templates";
import {
  connectOwnApp, connectOwnSchema, connectSignup, connectSignupSchema, disconnectAccount, getWhatsAppAccount, listWhatsAppAccounts, newTokenSchema, replaceToken, signupConfig,
} from "../services/whatsapp-connect";
import {
  cancelCampaign, createCampaign, getCampaign, listCampaigns, pauseCampaign, previewWhatsAppAudience, resumeCampaign, whatsappAudienceSchema, whatsappCampaignOptions,
} from "../services/whatsapp-campaigns";
import { addNumberGrant, getNumberAccess, listWhatsAppNumbers, removeNumberGrant } from "../services/whatsapp-numbers";
import { WHATSAPP_CAPTION_MAX, WHATSAPP_TABS, WHATSAPP_TEXT_MAX } from "../shared/whatsapp";
import { whatsappCampaignSchema } from "../shared/whatsapp-campaign";
import { buttonsSchema, linkSchema, listSchema, locationRequestSchema } from "../shared/whatsapp-choices";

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

const templateContent = z.object({
  type: z.literal("template"),
  name: z.string().max(512),
  language: z.string().max(10),
  variables: z.array(z.string().max(1024)).max(50),
  header: z.union([z.object({ text: z.string().max(60) }), z.object({ mediaId: id })]).optional(),
  buttons: z.array(z.string().max(2000)).max(10).optional(),
});
export type TemplateContent = z.input<typeof templateContent>;

const replyContent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), body: text }),
  z.object({ type: z.enum(["image", "video", "audio", "document", "sticker"]), mediaId: id, caption: z.string().trim().min(1).max(WHATSAPP_CAPTION_MAX).optional() }),
  buttonsSchema.extend({ type: z.literal("buttons") }),
  listSchema.extend({ type: z.literal("list") }),
  linkSchema.extend({ type: z.literal("link") }),
  locationRequestSchema.extend({ type: z.literal("location_request") }),
  z.object({ type: z.literal("reaction"), messageId: id, emoji: z.string().max(32) }),
  z.object({ type: z.literal("again"), messageId: id }),
  templateContent,
]);

export type ReplyContent = z.input<typeof replyContent>;

export const replyWhatsAppFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ conversationId: id, content: replyContent, replyTo: id.optional(), idempotencyKey: z.string().min(8).max(64) })))
  .handler(({ data }) => run(WRITE("whatsapp", "send"), (p) => replyWhatsApp(env, p, data)));

export const findWhatsAppPeopleFn = createServerFn({ method: "GET" })
  .validator(validate(z.object({ q: z.string().trim().max(80) })))
  .handler(({ data }) => read(READ("whatsapp", "send"), (p) => findWhatsAppPeople(env, p, data.q)));

export const startWhatsAppChatFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ numberId: id, to: phoneSchema, content: templateContent, idempotencyKey: z.string().min(8).max(64) })))
  .handler(({ data }) => run(WRITE("whatsapp", "send"), (p) => startWhatsAppChat(env, p, data)));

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

export const setWhatsAppBlockedFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ conversationId: id, blocked: z.boolean() })))
  .handler(({ data }) => run(WRITE("whatsapp", "send"), (p) => setWhatsAppBlocked(env, p, data.conversationId, data.blocked)));

export const fetchWhatsAppTemplates = createServerFn({ method: "GET" })
  .validator(validate(z.object({ accountId: id.optional() })))
  .handler(({ data }) => read(READ("whatsapp", "read"), (p) => listWhatsAppTemplates(env, p, data.accountId)));

export const refreshWhatsAppTemplatesFn = createServerFn({ method: "POST" }).handler(() =>
  run(WRITE("whatsapp", "manage"), (p) => refreshWhatsAppTemplates(env, p)),
);

export const createWhatsAppTemplateFn = createServerFn({ method: "POST" })
  .validator(validate(templateCreateSchema))
  .handler(({ data }) => run(WRITE("whatsapp", "manage"), (p) => createWhatsAppTemplate(env, p, data)));

export const deleteWhatsAppTemplateFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ accountId: id, id })))
  .handler(({ data }) => run(WRITE("whatsapp", "manage"), (p) => deleteWhatsAppTemplate(env, p, data)));

export const fetchWhatsAppNumbers = createServerFn({ method: "GET" }).handler(() =>
  read(READ("whatsapp", "manage"), async (p) => {
    const [numbers, accounts] = await Promise.all([listWhatsAppNumbers(env, p), listWhatsAppAccounts(env, p)]);
    return { numbers, accounts };
  }),
);

export const fetchNumberAccess = createServerFn({ method: "GET" })
  .validator(validate(z.object({ numberId: id })))
  .handler(({ data }) => read(READ("whatsapp", "manage"), orMissing((p) => getNumberAccess(env, p, data.numberId))));

export const addNumberGrantFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ numberId: id, memberId: id.optional(), teamId: id.optional() })))
  .handler(({ data }) => run(WRITE("whatsapp", "manage"), (p) => addNumberGrant(env, p, data)));

export const removeNumberGrantFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id })))
  .handler(({ data }) => run(WRITE("whatsapp", "manage"), (p) => removeNumberGrant(env, p, data.id)));

// Null config means Relay's own Meta app is not open to clients yet.
export const fetchWhatsAppSignup = createServerFn({ method: "GET" }).handler(() =>
  read(READ("whatsapp", "manage"), async () => ({ signup: signupConfig(env) })),
);

export const connectOwnAppFn = createServerFn({ method: "POST" })
  .validator(validate(connectOwnSchema))
  .handler(({ data }) => run(WRITE("whatsapp", "manage"), (p) => connectOwnApp(env, p, data)));

export const connectSignupFn = createServerFn({ method: "POST" })
  .validator(validate(connectSignupSchema))
  .handler(({ data }) => run(WRITE("whatsapp", "manage"), (p) => connectSignup(env, p, data)));

export const fetchWhatsAppAccount = createServerFn({ method: "GET" })
  .validator(validate(z.object({ accountId: id })))
  .handler(({ data }) => read(READ("whatsapp", "manage"), orMissing((p) => getWhatsAppAccount(env, p, data.accountId))));

export const replaceTokenFn = createServerFn({ method: "POST" })
  .validator(validate(newTokenSchema))
  .handler(({ data }) => run(WRITE("whatsapp", "manage"), (p) => replaceToken(env, p, data)));

export const disconnectAccountFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ accountId: id })))
  .handler(({ data }) => run(WRITE("whatsapp", "manage"), (p) => disconnectAccount(env, p, data.accountId)));

export const fetchWhatsAppCampaigns = createServerFn({ method: "GET" })
  .validator(validate(z.object({ numberId: id.optional(), cursor: z.string().max(100).optional() })))
  .handler(({ data }) => read(READ("campaign", "read"), orMissing((p) => listCampaigns(env, p, data))));

export const fetchWhatsAppCampaign = createServerFn({ method: "GET" })
  .validator(validate(z.object({ id })))
  .handler(({ data }) => read(READ("campaign", "read"), orMissing(async (p) => ({ campaign: await getCampaign(env, p, data.id) }))));

export const fetchWhatsAppCampaignOptions = createServerFn({ method: "GET" }).handler(() =>
  read(READ("campaign", "send"), (p) => whatsappCampaignOptions(env, p)),
);

export const previewWhatsAppAudienceFn = createServerFn({ method: "GET" })
  .validator(validate(whatsappAudienceSchema))
  .handler(({ data }) => read(READ("campaign", "read"), (p) => previewWhatsAppAudience(env, p, data)));

export const createWhatsAppCampaignFn = createServerFn({ method: "POST" })
  .validator(validate(whatsappCampaignSchema))
  .handler(({ data }) => run(WRITE("campaign", "send"), (p) => createCampaign(env, p, data)));

export const pauseWhatsAppCampaignFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id })))
  .handler(({ data }) => run(WRITE("campaign", "send"), (p) => pauseCampaign(env, p, data.id)));

export const resumeWhatsAppCampaignFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id })))
  .handler(({ data }) => run(WRITE("campaign", "send"), (p) => resumeCampaign(env, p, data.id)));

export const cancelWhatsAppCampaignFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id })))
  .handler(({ data }) => run(WRITE("campaign", "send"), (p) => cancelCampaign(env, p, data.id)));
