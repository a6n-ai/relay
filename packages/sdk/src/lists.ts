import type { Requester } from "./client";
import type { ListSummary } from "./types";

// The route returns every list of the app in one answer, so there is no cursor.
export const lists = (r: Requester) => ({
  list: () => r<ListSummary[]>("GET", "/lists"),
  get: (id: string) => r<ListSummary>("GET", `/lists/${encodeURIComponent(id)}`),
});
