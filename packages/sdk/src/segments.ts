import type { Requester } from "./client";
import type { SegmentSummary } from "./types";

// The route returns every segment of the app in one answer, so there is no cursor.
export const segments = (r: Requester) => ({
  list: () => r<SegmentSummary[]>("GET", "/segments"),
  get: (id: string) => r<SegmentSummary>("GET", `/segments/${encodeURIComponent(id)}`),
});
