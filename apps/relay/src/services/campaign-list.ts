import { encodeCursor } from "../core/cursor";
import type { Env } from "../env";
import type { CampaignSummary } from "../do/campaigns";
import type { CampaignChannel } from "../shared/campaign-channel";
import { PAGE_SIZE } from "../shared/limits";
import type { WhatsAppCampaignStatus } from "../shared/whatsapp-campaign";
import { listCampaigns } from "./campaigns";
import type { Principal } from "./principal";
import { listCampaigns as listWhatsAppCampaigns } from "./whatsapp-campaigns";

export type CampaignListRow = {
  id: string;
  appId: string;
  channel: CampaignChannel;
  name: string;
  status: CampaignSummary["status"] | WhatsAppCampaignStatus;
  section: string | null;
  tags: string[];
  /** Null on WhatsApp, where the report counts people. */
  recipients: number | null;
  scheduledAt: number | null;
  finishedAt: number | null;
  archived?: boolean;
  createdAt: number;
};

const newestFirst = (a: CampaignListRow, b: CampaignListRow) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1);

// Both channels page by creation time and id, so one cursor reads on in both.
export async function listAllCampaigns(
  env: Env,
  p: Principal,
  q: { appId: string; cursor?: string; channel?: CampaignChannel; archived?: boolean },
): Promise<{ rows: CampaignListRow[]; nextCursor: string | null }> {
  const { appId, cursor, channel, archived = false } = q;
  // Always asked, as it also checks that the app belongs to this workspace.
  const [email, whatsapp] = await Promise.all([
    listCampaigns(env, p, appId, cursor, undefined, archived),
    // WhatsApp campaigns cannot be archived, so the archived list holds none.
    channel === "email" || archived ? null : listWhatsAppCampaigns(env, p, { appId, cursor }),
  ]);
  const sources = [
    ...(channel === "whatsapp" ? [] : [{ next: email.nextCursor, rows: email.rows.map((c): CampaignListRow => ({
      id: c.id, appId: c.appId, channel: "email", name: c.name, status: c.status, section: c.section, tags: c.tags,
      recipients: c.recipients, archived: c.archivedAt !== null, scheduledAt: c.scheduledAt, finishedAt: c.finishedAt, createdAt: c.createdAt,
    })) }]),
    ...(whatsapp ? [{ next: whatsapp.nextCursor, rows: whatsapp.campaigns.map((c): CampaignListRow => ({
      id: c.id, appId: c.appId, channel: "whatsapp", name: c.name, status: c.status, section: null, tags: [],
      recipients: null, scheduledAt: c.scheduledAt, finishedAt: c.finishedAt, createdAt: c.createdAt,
    })) }] : []),
  ];
  const all = sources.flatMap((s) => s.rows).sort(newestFirst);
  const rows = all.slice(0, PAGE_SIZE);
  const last = rows.at(-1);
  const more = all.length > PAGE_SIZE || sources.some((s) => s.next !== null);
  return { rows, nextCursor: more && last ? encodeCursor(last.createdAt, last.id) : null };
}
