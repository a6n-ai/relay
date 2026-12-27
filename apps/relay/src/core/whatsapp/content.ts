import type { WhatsAppFileKind } from "../../shared/whatsapp";

// What a stored WhatsApp message says and carries. An incoming payload is Meta's own JSON, so every field may be missing;
// an outgoing one is Relay's WhatsAppContent, which has the same fields one level up.
export const MEDIA_KINDS = ["image", "video", "audio", "document", "sticker"] as const satisfies WhatsAppFileKind[];
export type MediaKind = WhatsAppFileKind;
export type MediaRef = { kind: MediaKind; metaMediaId: string; contentType: string; filename: string | null };

type Json = Record<string, any>;

const words = (...values: unknown[]): string | undefined => values.find((v): v is string => typeof v === "string" && v.trim() !== "")?.trim();
const parse = (payload: string): Json => {
  try {
    const value: unknown = JSON.parse(payload);
    return value && typeof value === "object" ? (value as Json) : {};
  } catch {
    return {};
  }
};
const contactNames = (raw: Json): string[] =>
  (Array.isArray(raw.contacts) ? raw.contacts : []).flatMap((c: Json) => words(c?.name?.formatted_name, c?.phones?.[0]?.phone) ?? []);

export function previewOf(type: string, raw: Json): string {
  const part = raw[type];
  const said = words(part?.body, part?.text, part?.caption, part?.button_reply?.title, part?.list_reply?.title);
  const label = (): string => {
    switch (type) {
      case "image": return "Photo";
      case "video": return "Video";
      case "audio": return part?.voice === true ? "Voice message" : "Audio";
      case "document": return words(part?.filename) ?? "Document";
      case "sticker": return "Sticker";
      case "location": return words(part?.name, part?.address) ?? "Location";
      case "contacts": return `Contact: ${contactNames(raw).join(", ") || "shared"}`;
      case "reaction": return words(part?.emoji) ? `Reacted ${words(part.emoji)}` : "Removed a reaction";
      case "unsupported": return "Unsupported message";
      default: return `[${type}]`;
    }
  };
  return (said ?? label()).slice(0, 200);
}

export function mediaOf(type: string, payload: string): MediaRef | null {
  const kind = MEDIA_KINDS.find((k) => k === type);
  const part = kind && parse(payload)[kind];
  // The ID becomes part of a URL that carries the access token.
  if (!kind || typeof part?.id !== "string" || !/^\w{1,100}$/.test(part.id)) return null;
  return { kind, metaMediaId: part.id, contentType: words(part.mime_type) ?? "application/octet-stream", filename: words(part.filename) ?? null };
}

const TAPPABLE = new Set(["buttons", "list", "link", "location_request"]);

// What the customer can tap under one of Relay's messages.
export function choicesOf(type: string, payload: string): string[] {
  if (!TAPPABLE.has(type)) return [];
  const raw = parse(payload);
  const titles = (list: unknown): string[] => (Array.isArray(list) ? list : []).flatMap((o: Json) => words(o?.title) ?? []);
  if (type === "buttons") return titles(raw.options);
  if (type === "list") return (Array.isArray(raw.sections) ? raw.sections : []).flatMap((s: Json) => titles(s?.rows));
  return type === "link" ? titles([{ title: raw.button }]) : ["Send location"];
}

export function textOf(type: string, preview: string | null, payload: string): string {
  const raw = parse(payload);
  if (type === "text") return words(raw.text?.body, raw.body) ?? preview ?? "";
  if (type === "template") return words(raw.text) ?? preview ?? "";
  if (TAPPABLE.has(type)) return [words(raw.header?.text), words(raw.body), words(raw.footer), words(raw.url)].filter(Boolean).join("\n\n") || (preview ?? "");
  const part = raw[type] ?? raw;
  if (MEDIA_KINDS.some((k) => k === type) && (raw[type] || raw.mediaId)) return words(part.caption) ?? "";
  if (type === "location" && Number.isFinite(part.latitude) && Number.isFinite(part.longitude)) {
    const { name, address, latitude, longitude } = part;
    return [words(name), words(address), `https://www.google.com/maps?q=${latitude},${longitude}`].filter(Boolean).join("\n");
  }
  if (type === "contacts" && Array.isArray(raw.contacts)) {
    const cards = raw.contacts.map((c: Json) =>
      [words(c?.name?.formatted_name), ...(Array.isArray(c?.phones) ? c.phones.map((p: Json) => words(p?.phone)) : [])].filter(Boolean).join("\n"),
    );
    return cards.filter(Boolean).join("\n\n") || (preview ?? "");
  }
  return preview ?? "";
}

export function reactionOf(payload: string): { metaMessageId: string; emoji: string | null } | null {
  const raw = parse(payload);
  const target = raw.reaction?.message_id ?? raw.metaMessageId;
  return typeof target === "string" ? { metaMessageId: target, emoji: words(raw.reaction?.emoji, raw.emoji) ?? null } : null;
}

// Meta's ID of the message this one answers.
export function quotedOf(payload: string): string | null {
  const raw = parse(payload);
  return words(raw.context?.id, raw.replyTo) ?? null;
}

export const isLoginCode = (type: string, payload: string): boolean => type === "template" && parse(payload).code === true;
