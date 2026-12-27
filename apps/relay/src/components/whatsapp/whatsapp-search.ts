import { WHATSAPP_TABS, type WhatsAppTab } from "../../shared/whatsapp";
import { oneOf, str } from "../lib/route-search";

export type WhatsAppSearch = { tab: WhatsAppTab; numberId?: string; cursor?: string; conversation?: string };

export function parseWhatsAppSearch(raw: Record<string, unknown>): WhatsAppSearch {
  return {
    tab: oneOf(WHATSAPP_TABS, raw.tab) ?? "open",
    numberId: str(raw.numberId),
    cursor: str(raw.cursor),
    conversation: str(raw.conversation),
  };
}
