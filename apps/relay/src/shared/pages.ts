/** An app's own web pages behind an unsubscribe link: where people choose, and what they see after. */
export const PAGE_KINDS = ["unsubscribe", "success"] as const;
export type PageKind = (typeof PAGE_KINDS)[number];
export const PAGE_LABEL: Record<PageKind, string> = { unsubscribe: "Unsubscribe page", success: "Success page" };

/** "default" is Relay's own page. "draft" has changes that people do not see yet. */
export type PageStatus = "default" | "draft" | "live";
export type PageSummary = { kind: PageKind; status: PageStatus; publishedAt: number | null };
