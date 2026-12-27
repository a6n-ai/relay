import { env } from "cloudflare:test";
import type { StoredTemplate } from "../src/core/whatsapp/templates";
import { clientFor } from "../src/do/client";
import { findWhatsAppNumber } from "../src/services/whatsapp-numbers";

// The approved template that sending tests use.
export const orderShipped: StoredTemplate = {
  id: "7001", name: "order_shipped", language: "en", category: "UTILITY", status: "APPROVED", reason: null,
  components: JSON.stringify([{ type: "BODY", text: "Order {{1}} is on its way." }]),
};

export async function storeTemplates(phoneNumberId: string, ...list: StoredTemplate[]) {
  const { workspaceId, accountId } = (await findWhatsAppNumber(env, phoneNumberId))!;
  // Meta's IDs are unique, and so is each test's number.
  for (const t of list) await clientFor(env, workspaceId).saveWhatsAppTemplate(workspaceId, accountId, t);
  return accountId;
}
