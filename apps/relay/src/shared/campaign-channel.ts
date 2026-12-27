export const CAMPAIGN_CHANNELS = ["email", "whatsapp"] as const;
export type CampaignChannel = (typeof CAMPAIGN_CHANNELS)[number];
export const CHANNEL_LABEL: Record<CampaignChannel, string> = { email: "Email", whatsapp: "WhatsApp" };
