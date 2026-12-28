import { type ApplyRequest, applyUrl, templateSupported } from "../core/domain-connect";
import { describeError } from "../core/log";
import type { Env } from "../env";
import type { DomainRecord } from "../shared/domains";

// Only platform admins see it until one real domain has been set up this way.
const OPEN_TO_ALL = false;

type Host = { zone: string; provider: string } | null;
type Viewer = { platformAdmin?: boolean };

const inPlace = (r: DomainRecord) => r.status === "verified" || r.status === "found";

/** A name as its zone knows it: "shop" for shop.example.com, and nothing for the zone itself. */
const hostIn = (zone: string, name: string) => (name === zone ? "" : name.slice(0, -zone.length - 1));

async function linkFor(env: Env, viewer: Viewer, host: Host, request: ApplyRequest): Promise<string | null> {
  if (!OPEN_TO_ALL && !viewer.platformAdmin) return null;
  if (host?.provider !== "Cloudflare" || !env.DOMAIN_CONNECT_PRIVATE_KEY) return null;
  if (!(await templateSupported(env, request.template))) return null;
  try {
    return await applyUrl(env.DOMAIN_CONNECT_PRIVATE_KEY, request);
  } catch (err) {
    // The records can still be added by hand, so the page opens without the button.
    console.error("domain connect link failed", request.template, describeError(err));
    return null;
  }
}

/** Where the owner approves a bounce domain's records. Null when they are in place, or when another service uses the name. */
export async function bounceSetupUrl(env: Env, viewer: Viewer, host: Host, bounceDomain: string, region: string, records: DomainRecord[], returnPath: string): Promise<string | null> {
  if (!host || records.every(inPlace) || records.some((r) => r.status === "different")) return null;
  return linkFor(env, viewer, host, {
    template: "relay-bounce",
    zone: host.zone,
    host: hostIn(host.zone, bounceDomain),
    region,
    redirectUri: `${env.BETTER_AUTH_URL}${returnPath}`,
  });
}

/**
 * Where the owner approves the records a domain still needs. One approval covers both kinds when bounces use "send".
 * With another bounce name DKIM goes first, and the page offers the bounce records once it is back.
 */
export async function domainSetupUrl(env: Env, viewer: Viewer, row: { id: string; domain: string; sesRegion: string }, host: Host, records: DomainRecord[]): Promise<string | null> {
  if (!host) return null;
  const returnPath = `/domains/${row.id}?setup=done`;
  const dkim = records.filter((r) => r.purpose === "dkim");
  const spf = records.filter((r) => r.purpose === "spf");
  if (dkim.length === 0) return null;
  if (dkim.every(inPlace)) return spf[0] ? bounceSetupUrl(env, viewer, host, spf[0].name, row.sesRegion, spf, returnPath) : null;
  const withBounces = spf[0]?.name === `send.${row.domain}` && !spf.every(inPlace) && spf.every((r) => r.status !== "different");
  return linkFor(env, viewer, host, {
    template: "relay-email",
    zone: host.zone,
    host: hostIn(host.zone, row.domain),
    ...(withBounces ? {} : { group: "signing" as const }),
    tokens: dkim.map((r) => r.name.slice(0, r.name.indexOf("."))),
    region: row.sesRegion,
    redirectUri: `${env.BETTER_AUTH_URL}${returnPath}`,
  });
}
