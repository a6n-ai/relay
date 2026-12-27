import type { WhatsAppFileKind } from "../../shared/whatsapp";
import type { ButtonsMessage, LinkMessage, ListMessage } from "../../shared/whatsapp-choices";
import type { MediaHeader } from "../../shared/whatsapp-template";
import { GRAPH_URL, scrub } from "./graph";
import { templateBody, type TemplateContent, type TemplateValues } from "./templates";

const TIMEOUT_MS = 20_000;
export const UPLOAD_TIMEOUT_MS = 4 * 60_000;

type ContactCard = { name: { formatted_name: string; first_name: string }; phones: { phone: string }[] };
type Plain =
  | { type: "text"; body: string }
  // mediaId is Relay's own; Meta's is made when the file is sent.
  | { type: WhatsAppFileKind; mediaId: string; caption?: string; filename?: string }
  | { type: "location"; latitude: number; longitude: number; name?: string; address?: string }
  | { type: "contacts"; contacts: ContactCard[] }
  | ({ type: "list" } & ListMessage)
  | ({ type: "link" } & LinkMessage)
  | { type: "location_request"; body: string };
type FileHeader = { kind: MediaHeader; filename?: string };
type SentButtons = { type: "buttons" } & Omit<ButtonsMessage, "header"> & { header?: { text: string } | FileHeader };
// What an app or a person asks for names Relay's messages; what is stored and sent names Meta's.
// "again" repeats one that failed, or whose result is unclear.
export type WhatsAppDraft = Plain | ({ type: "buttons" } & ButtonsMessage) | ({ type: "template" } & TemplateValues) | { type: "reaction"; messageId: string; emoji: string } | { type: "again"; messageId: string };
export type WhatsAppContent = (Plain | SentButtons | TemplateContent | { type: "reaction"; metaMessageId: string; emoji: string }) & { replyTo?: string };

// Meta may know a customer only by BSUID (business-scoped user ID), so exactly one of the two is given.
export type WhatsAppRecipient = { to: string; recipient?: never } | { recipient: string; to?: never };

// The file and the login code are known only at the moment of sending.
type Sendable = { content: WhatsAppContent; metaMediaId?: string; code?: string };
export type OutboundWhatsApp = WhatsAppRecipient & { messageId: string } & Sendable;

// unknown: Meta may have the message, so the caller must never resend it on its own.
export type SendOutcome =
  | { kind: "accepted"; metaMessageId: string }
  | { kind: "retry" | "rejected" | "unknown"; error: string };

// Codes with which Meta refuses a message for now: app, account, throughput and per-customer limits, outage, maintenance.
const TEMPORARY_CODES = new Set([4, 80007, 130429, 131016, 131056, 131057]);

type Tappable = { body: string; header?: { text: string } | FileHeader; footer?: string };

function interactive(type: string, m: Tappable, action: object, metaMediaId?: string) {
  const header =
    m.header &&
    ("text" in m.header
      ? { type: "text", text: m.header.text }
      : { type: m.header.kind, [m.header.kind]: { id: metaMediaId, filename: m.header.filename } });
  return { type: "interactive", interactive: { type, header, body: { text: m.body }, footer: m.footer && { text: m.footer }, action } };
}

function contentBody({ content, metaMediaId, code }: Sendable) {
  switch (content.type) {
    case "text":
      return { type: "text", text: { body: content.body, preview_url: false } };
    case "template":
      return templateBody(content, metaMediaId, code);
    case "location": {
      const { latitude, longitude, name, address } = content;
      return { type: "location", location: { latitude, longitude, name, address } };
    }
    case "contacts":
      return { type: "contacts", contacts: content.contacts };
    case "buttons":
      return interactive("button", content, { buttons: content.options.map((reply) => ({ type: "reply", reply })) }, metaMediaId);
    case "list":
      return interactive("list", content, { button: content.button, sections: content.sections });
    case "link":
      return interactive("cta_url", content, { name: "cta_url", parameters: { display_text: content.button, url: content.url } });
    case "location_request":
      return interactive("location_request_message", content, { name: "send_location" });
    case "reaction":
      return { type: "reaction", reaction: { message_id: content.metaMessageId, emoji: content.emoji } };
    default:
      return { type: content.type, [content.type]: { id: metaMediaId, caption: content.caption, filename: content.filename } };
  }
}

type MetaReply = { messages?: { id?: unknown }[]; error?: { code?: unknown; message?: unknown } } | null;

export async function sendWhatsApp(
  cfg: { token: string; phoneNumberId: string },
  msg: OutboundWhatsApp,
  fetchImpl: typeof fetch = fetch,
): Promise<SendOutcome> {
  let status: number;
  let raw: string;
  try {
    const res = await fetchImpl(`${GRAPH_URL}/${cfg.phoneNumberId}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${cfg.token}`, "content-type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        ...(msg.to === undefined ? { recipient: msg.recipient } : { to: msg.to }),
        // Meta returns this in status webhooks, which is how an unknown send finds its real status.
        biz_opaque_callback_data: msg.messageId,
        ...(msg.content.replyTo ? { context: { message_id: msg.content.replyTo } } : {}),
        ...contentBody(msg),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = res.status;
    raw = await res.text();
  } catch {
    return { kind: "unknown", error: "No answer from Meta" };
  }

  let reply: MetaReply = null;
  try {
    reply = JSON.parse(raw) as MetaReply;
  } catch {
    // Not JSON: judged by the HTTP status alone.
  }

  if (status >= 200 && status < 300) {
    const id = reply?.messages?.[0]?.id;
    return typeof id === "string" && id
      ? { kind: "accepted", metaMessageId: id }
      : { kind: "unknown", error: "Meta's answer had no message ID" };
  }

  const { error, temporary } = refusal(status, reply, cfg.token);
  if (temporary) return { kind: "retry", error };
  return { kind: status >= 500 || status === 408 ? "unknown" : "rejected", error };
}

function refusal(status: number, reply: MetaReply, token: string): { error: string; temporary: boolean } {
  const code = typeof reply?.error?.code === "number" ? reply.error.code : null;
  return {
    error: code === null ? `Meta answered HTTP ${status}` : `Meta error ${code}: ${scrub(String(reply?.error?.message ?? ""), token)}`,
    temporary: status === 429 || (code !== null && TEMPORARY_CODES.has(code)),
  };
}

// Shows the customer blue ticks up to this message. Only a courtesy, so a failure is left alone.
export async function markSeen(cfg: { token: string; phoneNumberId: string }, metaMessageId: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  try {
    const res = await fetchImpl(`${GRAPH_URL}/${cfg.phoneNumberId}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${cfg.token}`, "content-type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: metaMessageId }),
      signal: AbortSignal.timeout(5_000),
    });
    await res.body?.cancel();
  } catch {
    // Nothing to do.
  }
}

// Gives Meta the file before the message that shows it. Nothing reaches the customer here, so a failure may be tried again.
export async function uploadMedia(
  cfg: { token: string; phoneNumberId: string },
  file: { body: ReadableStream; size: number; contentType: string },
  fetchImpl: typeof fetch = fetch,
): Promise<{ kind: "uploaded"; metaMediaId: string } | { kind: "retry" | "rejected"; error: string }> {
  // Written out by hand: FormData would hold the whole file in memory.
  const boundary = `relay-${crypto.randomUUID()}`;
  const bytes = (text: string) => new TextEncoder().encode(text);
  const head = bytes(
    `--${boundary}\r\nContent-Disposition: form-data; name="messaging_product"\r\n\r\nwhatsapp\r\n` +
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="file"\r\nContent-Type: ${file.contentType}\r\n\r\n`,
  );
  const tail = bytes(`\r\n--${boundary}--\r\n`);
  const { readable, writable } = new FixedLengthStream(head.byteLength + file.size + tail.byteLength);
  const write = async (chunk: Uint8Array) => {
    const writer = writable.getWriter();
    await writer.write(chunk);
    writer.releaseLock();
  };
  const feed = (async () => {
    await write(head);
    await file.body.pipeTo(writable, { preventClose: true });
    await write(tail);
    await writable.close();
  })();
  // Meta may answer and hang up before it has read everything; its answer is what counts.
  feed.catch(() => {});
  try {
    const res = await fetchImpl(`${GRAPH_URL}/${cfg.phoneNumberId}/media`, {
      method: "POST",
      headers: { authorization: `Bearer ${cfg.token}`, "content-type": `multipart/form-data; boundary=${boundary}` },
      body: readable,
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    });
    const reply = (await res.json().catch(() => null)) as (MetaReply & { id?: unknown }) | null;
    if (res.ok && typeof reply?.id === "string" && reply.id) return { kind: "uploaded", metaMediaId: reply.id };
    const { error, temporary } = refusal(res.status, reply, cfg.token);
    return { kind: temporary || res.ok || res.status >= 500 || res.status === 408 ? "retry" : "rejected", error };
  } catch {
    return { kind: "retry", error: "Meta did not take the file" };
  }
}
