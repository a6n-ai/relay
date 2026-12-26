import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { WhatsAppContent } from "../core/whatsapp/meta";
import { coreDb } from "../db/core/client";
import { whatsappNumber } from "../db/core/schema";
import { clientFor } from "../do/client";
import type { Env } from "../env";
import { RelayError } from "../shared/errors";
import type { KeyPrincipal } from "./principal";

const phone = z.string().regex(/^\+[1-9]\d{6,14}$/, "phone must be in international format");

const common = {
  from: phone,
  to: phone.optional(),
  // Meta's business-scoped user ID: a country code, a dot, then letters and digits.
  recipient: z.string().regex(/^[A-Z]{2}\.[A-Za-z0-9.]{1,128}$/).optional(),
  idempotencyKey: z.string().min(1).max(255).optional(),
};

export const whatsappSendSchema = z
  .discriminatedUnion("type", [
    z.object({ ...common, type: z.literal("text"), text: z.object({ body: z.string().trim().min(1).max(4096) }) }),
    z.object({
      ...common,
      type: z.literal("template"),
      template: z.object({
        name: z.string().regex(/^[a-z0-9_]{1,512}$/),
        language: z.string().regex(/^[a-z]{2,3}(_[A-Z]{2})?$/),
        variables: z.array(z.string().min(1).max(1024)).max(50).default([]),
      }),
    }),
  ])
  .refine((v) => (v.to === undefined) !== (v.recipient === undefined), "give exactly one of to and recipient");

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
  const content: WhatsAppContent = data.type === "text" ? { type: "text", body: data.text.body } : { type: "template", ...data.template };
  return clientFor(env, p.workspaceId).sendWhatsApp(p.workspaceId, {
    appId: p.appId,
    accountId: number.accountId,
    numberId: number.id,
    to: data.to,
    recipient: data.recipient,
    content,
    idempotencyKey: data.idempotencyKey,
  });
}
