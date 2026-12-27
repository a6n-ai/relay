import { z } from "zod";
import { ID_MAX } from "./limits";
import { badTemplateValue, TEMPLATE_LIMITS } from "./whatsapp-template";

const DAY_MS = 24 * 60 * 60 * 1000;
// Meta keeps the header file for 30 days, and a large campaign can take days to finish.
export const CAMPAIGN_AHEAD_DAYS = 14;
export const CAMPAIGN_NAME_MAX = 100;

const words = z
  .string()
  .trim()
  .min(1)
  .max(TEMPLATE_LIMITS.body)
  .refine((v) => !badTemplateValue(v));
// The same words for everyone, or the contact's first name with what to say when there is none.
const value = z.discriminatedUnion("from", [
  z.object({ from: z.literal("text"), text: words }),
  z.object({ from: z.literal("first_name"), fallback: words }),
]);
export type CampaignValue = z.output<typeof value>;

export const whatsappCampaignSchema = z.object({
  numberId: z.string().min(1).max(ID_MAX),
  name: z.string().trim().min(1).max(CAMPAIGN_NAME_MAX),
  template: z.object({ name: z.string().min(1).max(512), language: z.string().min(1).max(20) }),
  variables: z.array(value).max(50),
  header: value.optional(),
  buttons: z.array(value).max(TEMPLATE_LIMITS.buttons).default([]),
  // A file uploaded for the template's header.
  mediaId: z.string().min(1).max(ID_MAX).optional(),
  segmentIds: z.array(z.string().min(1).max(ID_MAX)).min(1).max(50),
  // Now, when left out.
  at: z
    .number()
    .int()
    .refine((at) => at <= Date.now() + CAMPAIGN_AHEAD_DAYS * DAY_MS)
    .optional(),
});
export type WhatsAppCampaignInput = z.output<typeof whatsappCampaignSchema>;

export type WhatsAppCampaignStatus = "scheduled" | "sending" | "paused" | "sent" | "cancelled";
export type WhatsAppCampaignCounts = { people: number; waiting: number; sent: number; delivered: number; read: number; failed: number; unknown: number };
export type WhatsAppCampaignRow = {
  id: string;
  name: string;
  numberId: string;
  appId: string;
  status: WhatsAppCampaignStatus;
  templateName: string;
  // The message with its values, as most people read it.
  preview: string;
  segmentIds: string[];
  // True while the run waits for Meta's daily limit to free up.
  waiting: boolean;
  error: string | null;
  scheduledAt: number;
  startedAt: number | null;
  finishedAt: number | null;
};
export type WhatsAppCampaignView = WhatsAppCampaignRow & { counts: WhatsAppCampaignCounts };
export type WhatsAppAudience = { members: number; reachable: number; optedOut: number };
