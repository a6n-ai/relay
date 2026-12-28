import { env as testEnv } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { applyUrl, memoryTemplates, templateSupported } from "../src/core/domain-connect";
import type { Env } from "../src/env";
import { bounceSetupUrl, domainSetupUrl } from "../src/services/domain-setup";
import type { DomainRecord, RecordStatus } from "../src/shared/domains";

const REGION = "ap-south-1";
const TOKENS = ["one", "two", "three"];
const cloudflare = { zone: "example.com", provider: "Cloudflare" };
const admin = { platformAdmin: true };
let env: Env;
let publicKey: CryptoKey;

beforeAll(async () => {
  const pair = (await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  publicKey = pair.publicKey;
  const der = new Uint8Array((await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer);
  const lines = btoa(String.fromCharCode(...der)).match(/.{1,64}/g) ?? [];
  env = { ...(testEnv as Env), DOMAIN_CONNECT_PRIVATE_KEY: `-----BEGIN PRIVATE KEY-----\n${lines.join("\n")}\n-----END PRIVATE KEY-----\n` };
});

beforeEach(() => {
  memoryTemplates.add("relay-email").add("relay-bounce");
});

afterEach(() => {
  memoryTemplates.clear();
  vi.restoreAllMocks();
});

const row = (domain = "example.com") => ({ id: "dom_1", domain, sesRegion: REGION });
const dkim = (domain: string, status: RecordStatus): DomainRecord[] =>
  TOKENS.map((t) => ({ purpose: "dkim", type: "CNAME", name: `${t}._domainkey.${domain}`, value: `${t}.dkim.amazonses.com`, status }));
const spf = (name: string, status: RecordStatus): DomainRecord[] => [
  { purpose: "spf", type: "MX", name, value: `feedback-smtp.${REGION}.amazonses.com`, priority: 10, status },
  { purpose: "spf", type: "TXT", name, value: "v=spf1 include:amazonses.com ~all", status },
];

const asked = (link: string | null) => {
  if (!link) throw new Error("no link");
  const url = new URL(link);
  const { sig: _sig, key: _key, ...params } = Object.fromEntries(url.searchParams);
  return { template: url.pathname.split("/").at(-2), params };
};

describe("the link to approve records at Cloudflare", () => {
  it("is signed over exactly the text it carries", async () => {
    const link = await applyUrl(env.DOMAIN_CONNECT_PRIVATE_KEY!, {
      template: "relay-email",
      zone: "example.com",
      host: "shop",
      tokens: TOKENS,
      region: REGION,
      redirectUri: "https://relay.a6n.ai/domains/dom_1?setup=done",
    });
    expect(link).toMatch(/^https:\/\/dash\.cloudflare\.com\/domainconnect\/v2\/domainTemplates\/providers\/a6n\.ai\/services\/relay-email\/apply\?/);
    const query = link.slice(link.indexOf("?") + 1);
    const [signed, rest] = query.split("&key=");
    expect(rest).toMatch(/^_dck1&sig=/);
    const signature = Uint8Array.from(atob(new URL(link).searchParams.get("sig")!), (c) => c.charCodeAt(0));
    const verify = (text: string) => crypto.subtle.verify("RSASSA-PKCS1-v1_5", publicKey, signature, new TextEncoder().encode(text));
    expect(await verify(signed)).toBe(true);
    expect(await verify(signed.replace("shop", "other"))).toBe(false);
    expect(new URL(link).searchParams.get("redirect_uri")).toBe("https://relay.a6n.ai/domains/dom_1?setup=done");
  });

  it("is never made for bounce records without a name, which would land on the main domain", async () => {
    await expect(applyUrl(env.DOMAIN_CONNECT_PRIVATE_KEY!, { template: "relay-bounce", zone: "example.com", host: "", region: REGION, redirectUri: "https://x.test" })).rejects.toThrow("host");
  });
});

describe("what a domain asks for", () => {
  const forDomain = (domain: string, records: DomainRecord[]) => domainSetupUrl(env, admin, row(domain), cloudflare, records);

  it("asks for everything at once when bounces use send", async () => {
    const { template, params } = asked(await forDomain("example.com", [...dkim("example.com", "missing"), ...spf("send.example.com", "missing")]));
    expect(template).toBe("relay-email");
    expect(params).toEqual({ domain: "example.com", token1: "one", token2: "two", token3: "three", region: REGION, redirect_uri: "http://localhost/domains/dom_1?setup=done" });
  });

  it("names the subdomain the records go under", async () => {
    const { params } = asked(await forDomain("shop.example.com", [...dkim("shop.example.com", "missing"), ...spf("send.shop.example.com", "missing")]));
    expect(params).toMatchObject({ domain: "example.com", host: "shop" });
  });

  it("asks for DKIM first and the bounce records after, when bounces use another name", async () => {
    const first = asked(await forDomain("shop.example.com", [...dkim("shop.example.com", "missing"), ...spf("back.shop.example.com", "missing")]));
    expect(first).toMatchObject({ template: "relay-email", params: { groupId: "signing" } });
    const second = asked(await forDomain("shop.example.com", [...dkim("shop.example.com", "found"), ...spf("back.shop.example.com", "missing")]));
    expect(second).toMatchObject({ template: "relay-bounce", params: { domain: "example.com", host: "back.shop" } });
  });

  it("leaves a bounce name alone when another service uses it", async () => {
    const taken = spf("send.example.com", "different");
    expect(asked(await forDomain("example.com", [...dkim("example.com", "missing"), ...taken])).params.groupId).toBe("signing");
    expect(await forDomain("example.com", [...dkim("example.com", "verified"), ...taken])).toBeNull();
  });

  it("asks for nothing when every record is in place, or before the DKIM keys are known", async () => {
    expect(await forDomain("example.com", [...dkim("example.com", "verified"), ...spf("send.example.com", "found")])).toBeNull();
    expect(await forDomain("example.com", spf("send.example.com", "missing"))).toBeNull();
  });
});

describe("who is offered the link", () => {
  const records = spf("back.example.com", "missing");
  const link = (over: { env?: Env; viewer?: { platformAdmin?: boolean }; host?: typeof cloudflare | null } = {}) =>
    bounceSetupUrl(over.env ?? env, over.viewer ?? admin, over.host === undefined ? cloudflare : over.host, "back.example.com", REGION, records, "/domains/dom_1/bounce?name=back");

  it("needs a domain at Cloudflare, a signing key and a template Cloudflare has switched on", async () => {
    expect(asked(await link()).params.redirect_uri).toBe("http://localhost/domains/dom_1/bounce?name=back");
    expect(await link({ host: { zone: "example.com", provider: "GoDaddy" } })).toBeNull();
    expect(await link({ host: null })).toBeNull();
    expect(await link({ env: { ...env, DOMAIN_CONNECT_PRIVATE_KEY: undefined } })).toBeNull();
    memoryTemplates.delete("relay-bounce");
    expect(await link()).toBeNull();
  });

  it("is hidden from everyone but platform admins for now", async () => {
    expect(await link({ viewer: { platformAdmin: false } })).toBeNull();
  });

  it("does not break the page when the key cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await link({ env: { ...env, DOMAIN_CONNECT_PRIVATE_KEY: "not a key" } })).toBeNull();
  });
});

describe("asking Cloudflare about a template", () => {
  const answer = (status: number) => templateSupported(env, "relay-email", async () => new Response("{}", { status }));

  it("counts only a clear yes", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await answer(200)).toBe(true);
    expect(await answer(404)).toBe(false);
    expect(await templateSupported(env, "relay-email", async () => Promise.reject(new Error("offline")))).toBe(false);
  });
});
