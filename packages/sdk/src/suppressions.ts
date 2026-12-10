import type { Requester } from "./client";
import type { Page, Stream, Suppression, SuppressionReason } from "./types";

export const suppressions = (r: Requester) => ({
  list: (q: { prefix?: string; cursor?: string } = {}) => r<Page<Suppression>>("GET", "/suppressions", { query: q }),
  add: (input: { email: string; stream?: Stream }) => r<void>("POST", "/suppressions", { body: input }),
  remove: (email: string, reason: SuppressionReason) => r<void>("DELETE", `/suppressions/${encodeURIComponent(email)}`, { query: { reason } }),
});
