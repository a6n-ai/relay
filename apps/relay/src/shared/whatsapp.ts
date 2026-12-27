import { copyOf } from "./errors";

export const WHATSAPP_TABS = ["open", "mine", "solved"] as const;
export type WhatsAppTab = (typeof WHATSAPP_TABS)[number];
// Meta's limit for one text message.
export const WHATSAPP_TEXT_MAX = 4096;

export type WhatsAppCustomer = { phone: string | null; username: string | null; name: string | null };

export const customerHandle = (c: WhatsAppCustomer) => c.phone ?? (c.username ? `@${c.username}` : null);
export const customerName = (c: WhatsAppCustomer) => c.name || customerHandle(c) || "WhatsApp customer";

// Meta's codes for the refusals an operator can do something about.
const META_REASONS: Record<string, string> = {
  "131026": "This person cannot get WhatsApp messages on that number.",
  "131047": "More than 24 hours had passed since the customer's last message.",
  "131049": "WhatsApp limited how many marketing messages this person gets. Try again another day.",
  "131050": "This person turned off marketing messages from you.",
};

export function failureText(error: string | null): string {
  const code = /^Meta error (\d+)/.exec(error ?? "")?.[1];
  return (code && META_REASONS[code]) || copyOf(error ?? "") || "WhatsApp did not accept this message.";
}

// How long a free reply is still possible; null once it is not.
export function replyTimeLeft(replyUntil: number | null, now: number): string | null {
  const minutes = replyUntil === null ? 0 : Math.ceil((replyUntil - now) / 60_000);
  if (minutes <= 0) return null;
  return minutes < 60 ? `${minutes} min left to reply` : `${Math.floor(minutes / 60)} h left to reply`;
}
