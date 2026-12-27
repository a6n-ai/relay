import { describe, expect, it, vi } from "vitest";
import { dnsHost, lookup, memoryDns } from "../src/core/dns";
import type { Env } from "../src/env";

const env = {} as Env;
const answering = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("lookup over DNS", () => {
  it("joins split text, drops the final dot and skips other record types", async () => {
    const txt = answering(200, { Status: 0, Answer: [{ type: 5, data: "x.test." }, { type: 16, data: '"v=spf1 include:amazon" "ses.com ~all"' }] });
    expect(await lookup(env, "send.a.test", "TXT", txt)).toEqual(["v=spf1 include:amazonses.com ~all"]);
    const mx = answering(200, { Status: 0, Answer: [{ type: 15, data: "10 Feedback-SMTP.ap-south-1.amazonses.com." }] });
    expect(await lookup(env, "send.a.test", "MX", mx)).toEqual(["10 feedback-smtp.ap-south-1.amazonses.com"]);
  });

  it("tells a name that does not exist from DNS that did not answer", async () => {
    expect(await lookup(env, "a.test", "TXT", answering(200, { Status: 3 }))).toEqual([]);
    expect(await lookup(env, "a.test", "TXT", answering(200, { Status: 2 }))).toBeNull();
    expect(await lookup(env, "a.test", "TXT", answering(500, {}))).toBeNull();
  });
});

describe("dnsHost", () => {
  it("finds the zone above a subdomain and names its provider", async () => {
    memoryDns.preset("host-zone.test", "NS", ["kia.ns.cloudflare.com"]);
    const memory = { SES_TRANSPORT: "memory" } as Env;
    expect(await dnsHost(memory, "mail.host-zone.test")).toEqual({ zone: "host-zone.test", provider: "Cloudflare" });
    expect(await dnsHost(memory, "nowhere.test")).toBeNull();
  });
});
