import type { Env } from "../env";
import { describeError } from "./log";

const TYPE = { NS: 2, CNAME: 5, MX: 15, TXT: 16 } as const;
export type DnsType = keyof typeof TYPE;
type Answer = { Status: number; Answer?: { type: number; data: string }[] };

const NAME_NOT_FOUND = 3;

// "a" "b" is one long text cut in two, and host names end in a dot.
const clean = (type: DnsType, data: string) => (type === "TXT" ? data.replace(/"\s+"/g, "").replace(/^"|"$/g, "") : data.toLowerCase().replace(/\.$/, ""));

/** What public DNS holds now. Null when it could not be asked, which is not the same as empty. */
export async function lookup(env: Env, name: string, type: DnsType, fetchImpl: typeof fetch = fetch): Promise<string[] | null> {
  if (env.SES_TRANSPORT === "memory" && fetchImpl === fetch) return memoryDns.get(name, type);
  try {
    const res = await fetchImpl(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`, {
      headers: { accept: "application/dns-json" },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as Answer;
    if (body.Status === NAME_NOT_FOUND) return [];
    if (body.Status !== 0) return null;
    return (body.Answer ?? []).filter((a) => a.type === TYPE[type]).map((a) => clean(type, a.data));
  } catch (err) {
    console.error("dns lookup failed", type, describeError(err));
    return null;
  }
}

const memory = new Map<string, string[]>();
/** Tests preset the records that public DNS would hold. */
export const memoryDns = {
  get: (name: string, type: DnsType) => memory.get(`${type} ${name}`) ?? [],
  preset: (name: string, type: DnsType, values: string[]) => void memory.set(`${type} ${name}`, values),
};

const PROVIDERS: [suffix: string, name: string][] = [
  ["ns.cloudflare.com", "Cloudflare"],
  ["domaincontrol.com", "GoDaddy"],
  ["registrar-servers.com", "Namecheap"],
  ["googledomains.com", "Google Domains"],
  ["squarespacedns.com", "Squarespace"],
  ["vercel-dns.com", "Vercel"],
  ["digitalocean.com", "DigitalOcean"],
  ["dns-parking.com", "Hostinger"],
  ["wixdns.net", "Wix"],
  ["name-services.com", "Enom"],
  ["name.com", "Name.com"],
  ["gandi.net", "Gandi"],
];

const providerName = (server: string) =>
  /\.awsdns-\d+\./.test(server) ? "Amazon Route 53" : (PROVIDERS.find(([suffix]) => server.endsWith(`.${suffix}`))?.[1] ?? server.split(".").slice(-2).join("."));

/** Where the domain's records are kept: its own name servers, or those of the nearest parent that has some. */
export async function dnsHost(env: Env, domain: string): Promise<{ zone: string; provider: string } | null> {
  const labels = domain.split(".");
  for (let i = 0; i < labels.length - 1; i++) {
    const zone = labels.slice(i).join(".");
    const servers = await lookup(env, zone, "NS");
    if (servers === null) return null;
    if (servers[0]) return { zone, provider: providerName(servers[0]) };
  }
  return null;
}
