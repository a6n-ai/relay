export const GRAPH_URL = "https://graph.facebook.com/v27.0";
const TIMEOUT_MS = 20_000;

export type WhatsAppContent =
  | { type: "text"; body: string }
  | { type: "template"; name: string; language: string; variables: string[] };

// Meta may know a customer only by BSUID (business-scoped user ID), so exactly one of the two is given.
export type WhatsAppRecipient = { to: string; recipient?: never } | { recipient: string; to?: never };

export type OutboundWhatsApp = WhatsAppRecipient & { messageId: string; content: WhatsAppContent };

// unknown: Meta may have the message, so the caller must never resend it on its own.
export type SendOutcome =
  | { kind: "accepted"; metaMessageId: string }
  | { kind: "retry" | "rejected" | "unknown"; error: string };

// Codes with which Meta refuses a message for now: app, account, throughput and per-customer limits, outage, maintenance.
const TEMPORARY_CODES = new Set([4, 80007, 130429, 131016, 131056, 131057]);

function contentBody(content: WhatsAppContent) {
  if (content.type === "text") return { type: "text", text: { body: content.body, preview_url: false } };
  const { name, language, variables } = content;
  return {
    type: "template",
    template: {
      name,
      language: { code: language },
      ...(variables.length
        ? { components: [{ type: "body", parameters: variables.map((text) => ({ type: "text", text })) }] }
        : {}),
    },
  };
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
        ...contentBody(msg.content),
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

  const code = typeof reply?.error?.code === "number" ? reply.error.code : null;
  const error =
    code === null ? `Meta answered HTTP ${status}` : `Meta error ${code}: ${scrub(String(reply?.error?.message ?? ""), cfg.token)}`;
  if (status === 429 || (code !== null && TEMPORARY_CODES.has(code))) return { kind: "retry", error };
  return { kind: status >= 500 || status === 408 ? "unknown" : "rejected", error };
}

// The error is stored and shown to operators; Meta's text can quote the request.
const scrub = (text: string, token: string): string => text.replaceAll(token, "[token]").replace(/\d{7,}/g, "[number]");
