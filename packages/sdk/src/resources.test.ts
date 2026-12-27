import { describe, expect, it } from "vitest";
import { createRelayClient, Relay } from "./index";

const KEY = ["rk", "fake", "key"].join("_");

type Seen = { method: string; path: string; query: string; body: unknown; auth: string | null };

function harness(status = 200, body?: unknown) {
  const seen: Seen[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    const u = new URL(url);
    seen.push({
      method: init.method!,
      path: u.pathname.replace(/^\/api\/v1/, ""),
      query: u.search,
      body: init.body === undefined ? undefined : JSON.parse(init.body as string),
      auth: new Headers(init.headers).get("authorization"),
    });
    return new Response(status === 204 ? null : JSON.stringify(body ?? { data: {} }), { status });
  }) as unknown as typeof globalThis.fetch;
  return { seen, fetch, client: createRelayClient({ token: KEY, fetch }), relay: new Relay({ apiKey: KEY, fetch }) };
}

describe("campaigns", () => {
  it("lists with an optional cursor and keeps the page whole", async () => {
    const h = harness(200, { data: [{ id: "c1" }], nextCursor: "n" });
    expect(await h.client.campaigns.list()).toEqual({ data: [{ id: "c1" }], nextCursor: "n" });
    await h.client.campaigns.list("1.abc");
    expect(h.seen.map((s) => [s.method, s.path, s.query])).toEqual([
      ["GET", "/campaigns", ""],
      ["GET", "/campaigns", "?cursor=1.abc"],
    ]);
  });

  it("sends the search and status filter with the cursor", async () => {
    const h = harness(200, { data: [], nextCursor: null });
    await h.client.campaigns.list("c", { q: "x y", status: "sent" });
    await h.client.campaigns.list(undefined, { status: "draft" });
    expect(h.seen.map((s) => s.query)).toEqual(["?cursor=c&q=x+y&status=sent", "?status=draft"]);
  });

  it("reads, creates, updates, deletes and reads stats", async () => {
    const h = harness();
    await h.client.campaigns.get("c 1");
    await h.client.campaigns.create({ name: "N", templateId: "t1" });
    await h.client.campaigns.update("c1", { subject: "S", fromEmail: null });
    await h.client.campaigns.stats("c1");
    expect(h.seen.map((s) => [s.method, s.path, s.body])).toEqual([
      ["GET", "/campaigns/c%201", undefined],
      ["POST", "/campaigns", { name: "N", templateId: "t1" }],
      ["PATCH", "/campaigns/c1", { subject: "S", fromEmail: null }],
      ["GET", "/campaigns/c1/stats", undefined],
    ]);
  });

  it("answers void for remove and pause", async () => {
    const h = harness(204);
    expect(await h.client.campaigns.remove("c1")).toBeUndefined();
    expect(await h.client.campaigns.pause("c1")).toBeUndefined();
    expect(h.seen.map((s) => [s.method, s.path])).toEqual([
      ["DELETE", "/campaigns/c1"],
      ["POST", "/campaigns/c1/pause"],
    ]);
  });

  it("schedules, resumes and cancels with the route's own results", async () => {
    const h = harness(200, { data: { runSeq: 2 } });
    expect(await h.client.campaigns.schedule("c1", 1234)).toEqual({ runSeq: 2 });
    expect(await h.client.campaigns.resume("c1")).toEqual({ runSeq: 2 });
    const h2 = harness(200, { data: { dropped: 3 } });
    expect(await h2.client.campaigns.cancel("c1")).toEqual({ dropped: 3 });
    expect(h.seen.map((s) => [s.method, s.path, s.body])).toEqual([
      ["POST", "/campaigns/c1/schedule", { at: 1234 }],
      ["POST", "/campaigns/c1/resume", undefined],
    ]);
    expect(h2.seen[0].path).toBe("/campaigns/c1/cancel");
  });
});

describe("messages", () => {
  it("lists with filters and gets one without an envelope", async () => {
    const h = harness(200, { data: [], nextCursor: null });
    await h.client.messages.list({ status: "sent", email: "a@b.test", cursor: "c" });
    await h.client.messages.list();
    expect(h.seen.map((s) => [s.path, s.query])).toEqual([
      ["/messages", "?status=sent&email=a%40b.test&cursor=c"],
      ["/messages", ""],
    ]);
    const g = harness(200, { id: "msg_1", subject: "S" });
    expect(await g.client.messages.get("msg_1")).toEqual({ id: "msg_1", subject: "S" });
    expect(g.seen[0].path).toBe("/messages/msg_1");
  });
});

describe("automations", () => {
  it("covers list, get, create, update, remove, enable and disable", async () => {
    const h = harness();
    await h.client.automations.list();
    await h.client.automations.get("a1");
    await h.client.automations.create({ name: "N", segmentId: "l1", templateId: "t1", fromEmail: "f@x.test", delayHours: 2 });
    await h.client.automations.update("a1", { delayHours: 4 });
    await h.client.automations.enable("a1");
    await h.client.automations.disable("a1");
    expect(h.seen.map((s) => [s.method, s.path, s.body])).toEqual([
      ["GET", "/automations", undefined],
      ["GET", "/automations/a1", undefined],
      ["POST", "/automations", { name: "N", segmentId: "l1", templateId: "t1", fromEmail: "f@x.test", delayHours: 2 }],
      ["PATCH", "/automations/a1", { delayHours: 4 }],
      ["POST", "/automations/a1/enable", undefined],
      ["POST", "/automations/a1/disable", undefined],
    ]);
    const d = harness(204);
    expect(await d.client.automations.remove("a1")).toBeUndefined();
    expect([d.seen[0].method, d.seen[0].path]).toEqual(["DELETE", "/automations/a1"]);
  });
});

describe("segments and templates", () => {
  it("lists answer a plain array and get one", async () => {
    const h = harness(200, { data: [{ id: "l1" }] });
    expect(await h.client.segments.list()).toEqual([{ id: "l1" }]);
    await h.client.segments.get("l1");
    expect(h.seen.map((s) => [s.method, s.path])).toEqual([["GET", "/segments"], ["GET", "/segments/l1"]]);
  });

  it("templates page with a cursor and get one", async () => {
    const h = harness(200, { data: [], nextCursor: null });
    await h.client.templates.list("1.abc");
    await h.client.templates.get("t1");
    expect(h.seen.map((s) => [s.path, s.query])).toEqual([["/templates", "?cursor=1.abc"], ["/templates/t1", ""]]);
  });
});

describe("the server class", () => {
  it("mints a session", async () => {
    const h = harness(201, { data: { token: "t", expiresAt: 5 } });
    const out = await h.relay.sessions.create({
      subject: { id: "u1", name: "U" },
      grants: { campaign: ["read"] },
      origin: "https://staff.example.test",
      ttlSeconds: 60,
    });
    expect(out).toEqual({ token: "t", expiresAt: 5 });
    expect(h.seen[0]).toMatchObject({
      method: "POST",
      path: "/sessions",
      body: { subject: { id: "u1", name: "U" }, grants: { campaign: ["read"] }, origin: "https://staff.example.test", ttlSeconds: 60 },
      auth: `Bearer ${KEY}`,
    });
  });

  it("lists, adds and removes suppressions, encoding the email", async () => {
    const h = harness(200, { data: [], nextCursor: null });
    await h.relay.suppressions.list({ prefix: "a@", cursor: "c" });
    await h.relay.suppressions.list();
    const d = harness(204);
    await d.relay.suppressions.add({ email: "a@b.test", stream: "marketing" });
    await d.relay.suppressions.remove("a+tag@b.test", "manual");
    expect(h.seen.map((s) => [s.path, s.query])).toEqual([["/suppressions", "?prefix=a%40&cursor=c"], ["/suppressions", ""]]);
    expect(d.seen.map((s) => [s.method, s.path, s.query, s.body])).toEqual([
      ["POST", "/suppressions", "", { email: "a@b.test", stream: "marketing" }],
      ["DELETE", "/suppressions/a%2Btag%40b.test", "?reason=manual", undefined],
    ]);
  });

  it("keeps sessions and suppressions off the browser client", () => {
    const c = createRelayClient({ token: "x", fetch: (async () => new Response()) as unknown as typeof fetch });
    expect("sessions" in c).toBe(false);
    expect("suppressions" in c).toBe(false);
  });
});
