import { z } from "zod";
import { previewOf } from "./content";

// What Relay keeps of one webhook entry. Phones are +E.164; times are Meta's, in milliseconds.
export type WhatsAppIdentity = { phone: string | null; bsuid: string | null };
export type WhatsAppIncoming = WhatsAppIdentity & {
  kind: "message";
  metaMessageId: string;
  at: number;
  username: string | null;
  profileName: string | null;
  type: string;
  preview: string;
  payload: string;
};
// The customer moved to a new phone, which also gives them a new business-scoped ID.
export type WhatsAppMoved = WhatsAppIdentity & { kind: "moved"; metaMessageId: string; at: number; next: WhatsAppIdentity };
export type WhatsAppStatus = {
  kind: "status";
  metaMessageId: string;
  at: number;
  // Relay's own ID, returned by Meta because every send carries it.
  messageId: string | null;
  status: "sent" | "delivered" | "read" | "failed";
  error: string | null;
};
export type WhatsAppEvent = WhatsAppIncoming | WhatsAppMoved | WhatsAppStatus;

// A queue message may be 128 KB.
const MAX_JOB_BYTES = 100_000;

const id = z.string().min(1).max(512);
const digits = z.string().regex(/^\d{5,20}$/);
const at = z.string().regex(/^\d{1,11}$/).transform((s) => Number(s) * 1000);
const label = z.string().max(1000).optional().catch(undefined);

const contactSchema = z.object({ profile: z.object({ name: label, username: label }).optional(), wa_id: label, user_id: label });
const messageSchema = z
  .looseObject({ id, timestamp: at, type: z.string().min(1).max(50), from: digits.optional(), from_user_id: id.optional() })
  .refine((m) => m.from || m.from_user_id);
const systemSchema = z.object({ wa_id: digits.optional(), user_id: id.optional(), previous_user_id: id.optional() });
const statusSchema = z.object({
  id,
  timestamp: at,
  status: z.string(),
  biz_opaque_callback_data: id.optional(),
  errors: z.array(z.object({ code: z.number(), title: z.string().optional() })).optional(),
});
const valueSchema = z.object({
  metadata: z.object({ phone_number_id: id }),
  contacts: z.array(z.unknown()).default([]),
  messages: z.array(z.unknown()).default([]),
  statuses: z.array(z.unknown()).default([]),
});
const envelopeSchema = z.object({
  object: z.literal("whatsapp_business_account"),
  entry: z.array(z.object({ changes: z.array(z.object({ field: z.string(), value: z.unknown() })) })),
});

const STATUSES = new Map<string, WhatsAppStatus["status"]>([
  ["sent", "sent"],
  ["delivered", "delivered"],
  ["read", "read"],
  ["played", "read"],
  ["failed", "failed"],
]);
const e164 = (d: string | undefined) => (d ? `+${d}` : null);
const byteLength = (s: string) => new TextEncoder().encode(s).byteLength;

// Unreadable parts are skipped: Meta would send the same bytes again for days.
export function parseWhatsAppWebhook(body: unknown): { phoneNumberId: string; events: WhatsAppEvent[] }[] {
  const envelope = envelopeSchema.safeParse(body);
  if (!envelope.success) return [];
  const byNumber = new Map<string, WhatsAppEvent[]>();
  let skipped = 0;
  for (const change of envelope.data.entry.flatMap((e) => e.changes)) {
    if (change.field !== "messages") continue;
    const value = valueSchema.safeParse(change.value);
    if (!value.success) {
      skipped++;
      continue;
    }
    const contacts = value.data.contacts.flatMap((c) => contactSchema.safeParse(c).data ?? []);
    const phoneNumberId = value.data.metadata.phone_number_id;
    const events = byNumber.get(phoneNumberId) ?? [];
    byNumber.set(phoneNumberId, events);

    for (const raw of value.data.messages) {
      const m = messageSchema.safeParse(raw);
      if (!m.success) {
        skipped++;
        continue;
      }
      const { id: metaMessageId, timestamp, type, from, from_user_id: bsuid } = m.data;
      const base = { metaMessageId, at: timestamp, phone: e164(from), bsuid: bsuid ?? null };
      if (type === "system") {
        const s = systemSchema.safeParse(m.data.system).data;
        if (s?.wa_id || s?.user_id) {
          events.push({ ...base, kind: "moved", bsuid: s.previous_user_id ?? base.bsuid, next: { phone: e164(s.wa_id), bsuid: s.user_id ?? null } });
        } else skipped++;
        continue;
      }
      const profile = contacts.find((c) => (bsuid && c.user_id === bsuid) || (from && c.wa_id === from))?.profile;
      const payload = JSON.stringify(raw);
      events.push({
        ...base,
        kind: "message",
        username: profile?.username ?? null,
        profileName: profile?.name ?? null,
        type,
        preview: previewOf(type, m.data),
        payload: byteLength(payload) > MAX_JOB_BYTES / 4 ? JSON.stringify({ id: metaMessageId, type, truncated: true }) : payload,
      });
    }

    for (const raw of value.data.statuses) {
      const s = statusSchema.safeParse(raw);
      const status = s.success ? STATUSES.get(s.data.status) : undefined;
      if (!s.success || !status) {
        skipped++;
        continue;
      }
      const reason = s.data.errors?.[0];
      events.push({
        kind: "status",
        metaMessageId: s.data.id,
        at: s.data.timestamp,
        messageId: s.data.biz_opaque_callback_data ?? null,
        status,
        // Meta's text can quote the customer's number.
        error: status === "failed" ? `Meta error ${reason?.code ?? "unknown"}: ${(reason?.title ?? "").replace(/\d{7,}/g, "[number]").slice(0, 200)}` : null,
      });
    }
  }
  if (skipped > 0) console.warn("whatsapp webhook: skipped unreadable parts", skipped);
  return [...byNumber].flatMap(([phoneNumberId, events]) => chunk(events).map((part) => ({ phoneNumberId, events: part })));
}

function chunk(events: WhatsAppEvent[]): WhatsAppEvent[][] {
  const parts: WhatsAppEvent[][] = [];
  let size = Infinity;
  for (const event of events) {
    const bytes = byteLength(JSON.stringify(event));
    if (size + bytes > MAX_JOB_BYTES) {
      parts.push([]);
      size = 0;
    }
    parts[parts.length - 1].push(event);
    size += bytes;
  }
  return parts;
}

const TEMPLATE_FIELDS = new Set(["message_template_status_update", "message_template_components_update", "template_category_update"]);
const accountSchema = z.object({
  object: z.literal("whatsapp_business_account"),
  entry: z.array(z.object({ id: digits, changes: z.array(z.object({ field: z.string() })) })),
});

// WhatsApp accounts whose templates changed. What changed is read from Meta, so late or repeated webhooks do no harm.
export function templateAccounts(body: unknown): string[] {
  const parsed = accountSchema.safeParse(body);
  if (!parsed.success) return [];
  return [...new Set(parsed.data.entry.filter((x) => x.changes.some((c) => TEMPLATE_FIELDS.has(c.field))).map((x) => x.id))];
}
