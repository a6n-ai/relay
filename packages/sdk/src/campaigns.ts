import type { Requester } from "./client";
import type { Campaign, CampaignFilter, CampaignInput, CampaignPatch, CampaignStats, CampaignSummary, Page, RunCancelled, RunStarted } from "./types";

export const campaigns = (r: Requester) => ({
  list: (cursor?: string, filter: CampaignFilter = {}) => r<Page<CampaignSummary>>("GET", "/campaigns", { query: { cursor, ...filter } }),
  get: (id: string) => r<Campaign>("GET", `/campaigns/${encodeURIComponent(id)}`),
  create: (input: CampaignInput) => r<Campaign>("POST", "/campaigns", { body: input }),
  update: (id: string, patch: CampaignPatch) => r<Campaign>("PATCH", `/campaigns/${encodeURIComponent(id)}`, { body: patch }),
  remove: (id: string) => r<void>("DELETE", `/campaigns/${encodeURIComponent(id)}`),
  stats: (id: string) => r<CampaignStats>("GET", `/campaigns/${encodeURIComponent(id)}/stats`),
  schedule: (id: string, at: number) => r<RunStarted>("POST", `/campaigns/${encodeURIComponent(id)}/schedule`, { body: { at } }),
  pause: (id: string) => r<void>("POST", `/campaigns/${encodeURIComponent(id)}/pause`),
  resume: (id: string) => r<RunStarted>("POST", `/campaigns/${encodeURIComponent(id)}/resume`),
  cancel: (id: string) => r<RunCancelled>("POST", `/campaigns/${encodeURIComponent(id)}/cancel`),
});
