import type { Requester } from "./client";
import type { Page, Template, TemplateSummary } from "./types";

export const templates = (r: Requester) => ({
  list: (cursor?: string) => r<Page<TemplateSummary>>("GET", "/templates", { query: { cursor } }),
  get: (id: string) => r<Template>("GET", `/templates/${encodeURIComponent(id)}`),
});
