import type { Env } from "../env";
import { describeError } from "./log";

// Domain Connect (domainconnect.org): the domain's owner approves our records at their DNS provider, which then adds them.
// The templates are public files in github.com/Domain-Connect/Templates.
const PROVIDER_ID = "a6n.ai";
// Names the TXT record under domainconnect.a6n.ai that holds the public half of the signing key.
const KEY_NAME = "_dck1";
// Fixed, not read from the domain's own DNS, so a domain can never send its owner to a page of its choosing.
const CLOUDFLARE_API = "https://api.cloudflare.com/client/v4/dns/domainconnect";
const CLOUDFLARE_PAGE = "https://dash.cloudflare.com/domainconnect";

export type ApplyRequest = { zone: string; host: string; redirectUri: string } & (
  | { template: "relay-email"; group?: "signing" | "bounce"; tokens: string[]; region: string }
  | { template: "relay-bounce"; region: string }
);

const templatePath = (template: ApplyRequest["template"]) => `/v2/domainTemplates/providers/${PROVIDER_ID}/services/${template}`;

/** Tests choose what Cloudflare would support. */
export const memoryTemplates = new Set<ApplyRequest["template"]>();

/** Whether Cloudflare has switched a template on. An unanswered question counts as no: the records can still be added by hand. */
export async function templateSupported(env: Env, template: ApplyRequest["template"], fetchImpl: typeof fetch = fetch): Promise<boolean> {
  if (env.SES_TRANSPORT === "memory" && fetchImpl === fetch) return memoryTemplates.has(template);
  try {
    const res = await fetchImpl(`${CLOUDFLARE_API}${templatePath(template)}`, { signal: AbortSignal.timeout(3000) });
    return res.ok;
  } catch (err) {
    console.error("domain connect lookup failed", template, describeError(err));
    return false;
  }
}

const bytesOf = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

async function signatureOf(pem: string, text: string): Promise<string> {
  const der = bytesOf(pem.replace(/-----[^-]+-----|\s/g, ""));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(signature)));
}

/** The page at Cloudflare where the owner approves the records. */
export async function applyUrl(privateKey: string, request: ApplyRequest): Promise<string> {
  // Cloudflare ignores the template's own rule here, and the records would land on the main domain.
  if (request.template === "relay-bounce" && !request.host) throw new Error("a bounce template needs a host");
  const params: [string, string][] = [["domain", request.zone]];
  if (request.host) params.push(["host", request.host]);
  if (request.template === "relay-email") {
    if (request.tokens.length !== 3) throw new Error("the email template needs three DKIM keys");
    params.push(...request.tokens.map((token, i): [string, string] => [`token${i + 1}`, token]));
  }
  params.push(["region", request.region]);
  if (request.template === "relay-email" && request.group) params.push(["groupId", request.group]);
  params.push(["redirect_uri", request.redirectUri]);
  // The signature covers this exact text, so it goes last and nothing is encoded again.
  const query = params.map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join("&");
  const sig = encodeURIComponent(await signatureOf(privateKey, query));
  return `${CLOUDFLARE_PAGE}${templatePath(request.template)}/apply?${query}&key=${KEY_NAME}&sig=${sig}`;
}
