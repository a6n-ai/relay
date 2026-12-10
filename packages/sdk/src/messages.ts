import type { Requester } from "./client";
import type { Message, MessageSummary, Page } from "./types";

export const messages = (r: Requester) => ({
  list: (q: { status?: string; email?: string; cursor?: string } = {}) => r<Page<MessageSummary>>("GET", "/messages", { query: q }),
  get: (id: string) => r<Message>("GET", `/messages/${encodeURIComponent(id)}`),
});
