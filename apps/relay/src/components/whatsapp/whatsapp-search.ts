import { WHATSAPP_TABS, type WhatsAppTab } from "../../shared/whatsapp";
import { oneOf, str } from "../lib/route-search";

// Campaigns have their own tab: one entry each, not one per person.
export const INBOX_TABS = [...WHATSAPP_TABS, "campaigns"] as const;
export type InboxTab = WhatsAppTab | "campaigns";
export type WhatsAppSearch = { tab: InboxTab; numberId?: string; cursor?: string; conversation?: string; campaign?: string };

export function parseWhatsAppSearch(raw: Record<string, unknown>): WhatsAppSearch {
  return {
    tab: oneOf(INBOX_TABS, raw.tab) ?? "open",
    numberId: str(raw.numberId),
    cursor: str(raw.cursor),
    conversation: str(raw.conversation),
    campaign: str(raw.campaign),
  };
}
