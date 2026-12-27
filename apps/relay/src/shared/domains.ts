/** "dkim" signs mail as the domain. "spf" names who may send for it and where bounces go. */
export type DnsRecord = { purpose: "dkim" | "spf"; type: "CNAME" | "MX" | "TXT"; name: string; value: string; priority?: number };

/** "found" is in DNS but not confirmed by the mail provider yet. "unknown" means DNS could not be asked. */
export type RecordStatus = "verified" | "found" | "different" | "missing" | "unknown";
export type DomainRecord = DnsRecord & { status: RecordStatus };

/** What a check did about bounces. "refused": the records are there, but the mail provider would not switch them on. */
export type BounceState = "on" | "waiting" | "missing" | "refused";

/** Where undelivered mail returns. "failed": the provider stopped looking for its records. */
export type BounceDomain = { domain: string; status: "on" | "waiting" | "failed" };

/** The pages of one domain. */
export const DOMAIN_TABS = ["records", "addresses", "bounces", "settings"] as const;
export type DomainTab = (typeof DOMAIN_TABS)[number];
