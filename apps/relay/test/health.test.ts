import { env, SELF } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";

describe("GET /api/health", () => {
  it("returns ok with D1 reachable", async () => {
    const res = await SELF.fetch("https://relay.test/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, d1: true });
  });
});

describe("security headers", () => {
  it("forbids framing by other sites and sets HSTS and nosniff on every response", async () => {
    const res = await SELF.fetch("https://relay.test/api/health");
    expect(res.headers.get("content-security-policy")).toBe("frame-ancestors 'self'");
    expect(res.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("strict-transport-security")).toMatch(/^max-age=\d+/);
  });
});

describe("GET /api/health with D1 down", () => {
  it("answers 503 and ok:false", async () => {
    const spy = vi.spyOn(env.CORE_DB, "prepare").mockImplementation(() => {
      throw new Error("D1 down");
    });
    const res = await SELF.fetch("https://relay.test/api/health");
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, d1: false });
    spy.mockRestore();
  });
});
