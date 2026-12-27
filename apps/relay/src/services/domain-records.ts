import { lookup } from "../core/dns";
import type { SesIdentity } from "../core/ses-identity";
import type { Env } from "../env";
import type { DnsRecord, DomainRecord, RecordStatus } from "../shared/domains";

type Row = { domain: string; sesRegion: string };

// "send" is what other services use too, so a second name is ready for when it is taken.
const BOUNCE_NAMES = ["send", "relay"];
const SPF_SOURCE = "include:amazonses.com";

const dkimOf = (domain: string, identity: SesIdentity | null): DnsRecord[] =>
  (identity?.dkimTokens ?? []).map((token) => ({
    purpose: "dkim",
    type: "CNAME",
    name: `${token}._domainkey.${domain}`,
    value: `${token}.dkim.amazonses.com`,
  }));

const spfOf = (bounceDomain: string, region: string): DnsRecord[] => [
  { purpose: "spf", type: "MX", name: bounceDomain, value: `feedback-smtp.${region}.amazonses.com`, priority: 10 },
  { purpose: "spf", type: "TXT", name: bounceDomain, value: `v=spf1 ${SPF_SOURCE} ~all` },
];

/** The records in use, as the mail provider knows them. */
export const recordsInUse = (row: Row, identity: SesIdentity | null): DnsRecord[] => [
  ...dkimOf(row.domain, identity),
  ...(identity?.mailFrom ? spfOf(identity.mailFrom.domain, row.sesRegion) : []),
];

const isOurs = (record: DnsRecord, found: string) => {
  if (record.type === "TXT") return found.startsWith("v=spf1") && found.includes(SPF_SOURCE);
  // An MX answer reads "10 host".
  return (record.type === "MX" ? found.split(/\s+/).at(-1) : found) === record.value;
};

async function statusInDns(env: Env, record: DnsRecord): Promise<RecordStatus> {
  const found = await lookup(env, record.name, record.type);
  if (found === null) return "unknown";
  if (found.some((value) => isOurs(record, value))) return "found";
  // Other text records can share the name; only a second SPF record is in the way.
  const inTheWay = record.type === "TXT" ? found.filter((value) => value.startsWith("v=spf1")) : found;
  return inTheWay.length > 0 ? "different" : "missing";
}

const checkAll = (env: Env, records: DnsRecord[]) =>
  Promise.all(records.map(async (record): Promise<DomainRecord> => ({ ...record, status: await statusInDns(env, record) })));

/** The records a bounce domain needs, before anything uses it. */
export const bounceRecords = (env: Env, bounceDomain: string, region: string) => checkAll(env, spfOf(bounceDomain, region));

/** The bounce records to add: under the first name that is free or already holds ours. */
async function proposedSpf(env: Env, row: Row): Promise<DomainRecord[]> {
  let records: DomainRecord[] = [];
  for (const name of BOUNCE_NAMES) {
    records = await checkAll(env, spfOf(`${name}.${row.domain}`, row.sesRegion));
    if (records.every((r) => r.status !== "different")) break;
  }
  return records;
}

/** Every record of a domain with its own status. What the mail provider has verified counts for more than one DNS lookup. */
export async function recordsWithStatus(env: Env, row: Row, identity: SesIdentity | null): Promise<DomainRecord[]> {
  const verified = (records: DnsRecord[]) => records.map((r): DomainRecord => ({ ...r, status: "verified" }));
  const dkim = dkimOf(row.domain, identity);
  const mailFrom = identity?.mailFrom;
  const [dkimRecords, spfRecords] = await Promise.all([
    identity?.dkimStatus === "SUCCESS" ? verified(dkim) : checkAll(env, dkim),
    mailFrom
      ? mailFrom.status === "SUCCESS"
        ? verified(spfOf(mailFrom.domain, row.sesRegion))
        : checkAll(env, spfOf(mailFrom.domain, row.sesRegion))
      : proposedSpf(env, row),
  ]);
  return [...dkimRecords, ...spfRecords];
}
