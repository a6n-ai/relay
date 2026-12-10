import { describe, expect, it } from "vitest";
import { createRelayClient, RelayError } from "./index";

const TOKEN = ["tok", "secret", "value"].join("_");

type Call = { url: string; init: RequestInit };
const reply = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status });

function fake(...responses: (Response | Error)[]) {
  const calls: Call[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const next = responses.shift() ?? reply(500);
    if (next instanceof Error) throw next;
    return next;
  }) as unknown as typeof globalThis.fetch;
  return { calls, fetch };
}

const header = (c: Call, name: string) => new Headers(c.init.headers).get(name);

describe("createRelayClient request core", () => {
  it("sends the bearer and joins the path to the default base url", async () => {
    const { calls, fetch } = fake(reply(200, { data: { id: "a" } }));
    await createRelayClient({ token: TOKEN, fetch }).request("GET", "/campaigns/a");
    expect(calls[0].url).toBe("https://relay.a6n.ai/api/v1/campaigns/a");
    expect(header(calls[0], "authorization")).toBe(`Bearer ${TOKEN}`);
  });

  it("honours baseUrl and drops a trailing slash", async () => {
    const { calls, fetch } = fake(reply(200, { data: 1 }));
    await createRelayClient({ token: TOKEN, fetch, baseUrl: "https://relay.test/" }).request("GET", "/x");
    expect(calls[0].url).toBe("https://relay.test/api/v1/x");
  });

  it("adds query params and skips undefined ones", async () => {
    const { calls, fetch } = fake(reply(200, { data: [], nextCursor: null }));
    await createRelayClient({ token: TOKEN, fetch }).request("GET", "/messages", { query: { status: "sent", email: undefined, cursor: "a b" } });
    expect(calls[0].url).toBe("https://relay.a6n.ai/api/v1/messages?status=sent&cursor=a+b");
  });

  it("sends a JSON body with a content-type, and none without a body", async () => {
    const { calls, fetch } = fake(reply(200, { data: 1 }), reply(200, { data: 1 }));
    const c = createRelayClient({ token: TOKEN, fetch });
    await c.request("POST", "/campaigns", { body: { name: "C" } });
    await c.request("GET", "/campaigns");
    expect(calls[0].init.body).toBe('{"name":"C"}');
    expect(header(calls[0], "content-type")).toBe("application/json");
    expect(calls[1].init.body).toBeUndefined();
    expect(header(calls[1], "content-type")).toBeNull();
  });

  it("unwraps data, keeps pages whole, and returns plain bodies as they are", async () => {
    const { fetch } = fake(reply(200, { data: { id: "a" } }), reply(200, { data: [{ id: "a" }], nextCursor: null }), reply(200, { id: "m" }));
    const c = createRelayClient({ token: TOKEN, fetch });
    expect(await c.request("GET", "/one")).toEqual({ id: "a" });
    expect(await c.request("GET", "/many")).toEqual({ data: [{ id: "a" }], nextCursor: null });
    expect(await c.request("GET", "/plain")).toEqual({ id: "m" });
  });

  it("returns undefined for a 204", async () => {
    const { fetch } = fake(reply(204));
    expect(await createRelayClient({ token: TOKEN, fetch }).request("DELETE", "/x")).toBeUndefined();
  });

  it("turns a non-2xx into RelayError with status and the server text", async () => {
    const { fetch } = fake(reply(404, { error: "not found" }), reply(502));
    const c = createRelayClient({ token: TOKEN, fetch });
    const err = await c.request("GET", "/x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RelayError);
    expect(err).toMatchObject({ status: 404, message: "not found" });
    expect(await c.request("GET", "/y").catch((e: unknown) => e)).toMatchObject({ status: 502, message: "HTTP 502" });
  });

  it("turns a network failure into RelayError status 0", async () => {
    const { fetch } = fake(new TypeError("fetch failed"));
    const err = await createRelayClient({ token: TOKEN, fetch }).request("GET", "/x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RelayError);
    expect((err as RelayError).status).toBe(0);
  });

  it("never lets the bearer into an error", async () => {
    const { fetch } = fake(reply(401, { error: `bad token ${TOKEN}` }), new TypeError(`fetch failed ${TOKEN}`));
    const c = createRelayClient({ token: TOKEN, fetch });
    for (let i = 0; i < 2; i++) {
      const err = (await c.request("GET", "/x").catch((e: unknown) => e)) as RelayError;
      expect(err.message).not.toContain(TOKEN);
      expect(JSON.stringify(err)).not.toContain(TOKEN);
      expect(String(err.stack)).not.toContain(TOKEN);
    }
  });
});

describe("401 handling", () => {
  it("surfaces a 401 at once without getToken", async () => {
    const { calls, fetch } = fake(reply(401, { error: "unauthorized" }));
    const err = await createRelayClient({ token: TOKEN, fetch }).request("GET", "/x").catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 401 });
    expect(calls).toHaveLength(1);
  });

  it("fetches a token with getToken when none is given", async () => {
    const { calls, fetch } = fake(reply(200, { data: 1 }));
    await createRelayClient({ getToken: async () => "first", fetch }).request("GET", "/x");
    expect(header(calls[0], "authorization")).toBe("Bearer first");
  });

  it("refreshes once on a 401 and retries with the new token", async () => {
    const { calls, fetch } = fake(reply(401, { error: "unauthorized" }), reply(200, { data: "ok" }));
    let n = 0;
    const c = createRelayClient({ token: "stale", getToken: async () => `fresh${++n}`, fetch });
    expect(await c.request("POST", "/x", { body: { a: 1 } })).toBe("ok");
    expect(calls.map((x) => header(x, "authorization"))).toEqual(["Bearer stale", "Bearer fresh1"]);
    expect(calls[1].init.body).toBe('{"a":1}');
    await c.request("GET", "/y").catch(() => undefined);
    expect(header(calls[2], "authorization")).toBe("Bearer fresh1");
  });

  it("retries exactly once and surfaces the second 401", async () => {
    const { calls, fetch } = fake(reply(401, { error: "unauthorized" }), reply(401, { error: "unauthorized" }), reply(200, { data: 1 }));
    let n = 0;
    const c = createRelayClient({ getToken: async () => `t${++n}`, fetch });
    const err = await c.request("GET", "/x").catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 401 });
    expect(calls).toHaveLength(2);
    expect(n).toBe(2);
  });

  it("shares one token fetch across parallel requests, at first use and after a 401", async () => {
    let n = 0;
    const first = fake(reply(200, { data: 1 }), reply(200, { data: 2 }), reply(200, { data: 3 }));
    const c1 = createRelayClient({ getToken: async () => `t${++n}`, fetch: first.fetch });
    await Promise.all([c1.request("GET", "/a"), c1.request("GET", "/b"), c1.request("GET", "/c")]);
    expect(n).toBe(1);

    n = 0;
    const stale = fake(reply(401, { error: "unauthorized" }), reply(401, { error: "unauthorized" }), reply(200, { data: 1 }), reply(200, { data: 2 }));
    const c2 = createRelayClient({ token: "old", getToken: async () => `t${++n}`, fetch: stale.fetch });
    await Promise.all([c2.request("GET", "/a"), c2.request("GET", "/b")]);
    expect(n).toBe(1);
    expect(stale.calls.slice(2).map((x) => header(x, "authorization"))).toEqual(["Bearer t1", "Bearer t1"]);
  });

  it("does not retry other statuses", async () => {
    const { calls, fetch } = fake(reply(403, { error: "forbidden" }));
    const c = createRelayClient({ getToken: async () => "t", fetch });
    await c.request("GET", "/x").catch(() => undefined);
    expect(calls).toHaveLength(1);
  });
});

describe("construction", () => {
  it("needs a token or getToken", () => {
    expect(() => createRelayClient({})).toThrow(RelayError);
  });
});
