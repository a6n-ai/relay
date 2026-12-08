import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import type { Env } from "../src/env";
import { createAuth } from "../src/auth";
import { deviceFor, issuePass } from "../src/auth/known-device";
import { memoryOtpMailer } from "../src/auth/otp-mailer";
import { applyMigrations } from "./migrate";
import { BASE, cookieFor, freshIp, headersFor, insertUser, json, ORIGIN, sendOtp } from "./console-helpers";

beforeAll(async () => {
  await applyMigrations();
});

const PASSWORD = ["correct", "horse", "battery", "1"].join("-");
const WRONG = ["not", "the", "password", "1"].join("-");

// Every call comes from a new network address, as someone rotating addresses would.
const post = (path: string, body: unknown, cookie = "") =>
  SELF.fetch(`${BASE}${path}`, { method: "POST", headers: { ...json, origin: ORIGIN, ...freshIp(), ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });

const knownCookie = (res: Response) => res.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("relay.known="));
const signInWith = (email: string, password: string, cookie = "") => post("/sign-in/email", { email, password }, cookie);
const askCode = (email: string, cookie = "") => post("/email-otp/send-verification-otp", { email, type: "sign-in" }, cookie);

async function withPassword(email: string) {
  const cookie = await cookieFor(email, "user");
  await createAuth(env as Env).api.setPassword({ headers: headersFor(cookie), body: { newPassword: PASSWORD } });
}

// What a stranger who only knows the address can do.
async function fillPasswordCount(email: string) {
  for (let i = 0; i < 11; i++) await signInWith(email, WRONG);
}

describe("a stranger cannot lock someone out", () => {
  it("lets a browser that has signed in before keep using its password", async () => {
    await withPassword("kd-pw@example.com");
    const known = knownCookie(await signInWith("kd-pw@example.com", PASSWORD))!;
    await fillPasswordCount("kd-pw@example.com");
    expect((await signInWith("kd-pw@example.com", PASSWORD)).status).toBe(429);
    expect((await signInWith("kd-pw@example.com", PASSWORD, known)).status).toBe(200);
  });

  it("lets a browser that signed in by code still ask for a code", async () => {
    await insertUser("kd-code@example.com", "user");
    const otp = await sendOtp("kd-code@example.com");
    const known = knownCookie(await post("/sign-in/email-otp", { email: "kd-code@example.com", otp }))!;
    for (let i = 0; i < 6; i++) await askCode("kd-code@example.com");
    expect((await askCode("kd-code@example.com")).status).toBe(429);
    expect((await askCode("kd-code@example.com", known)).status).toBe(200);
  });

  it("still limits a known browser, on its own count", async () => {
    await withPassword("kd-limit@example.com");
    const known = knownCookie(await signInWith("kd-limit@example.com", PASSWORD))!;
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await signInWith("kd-limit@example.com", WRONG, known)).status);
    expect(statuses[10]).toBe(429);
  });

  it("gives no extra tries for collecting many passes", async () => {
    await withPassword("kd-many@example.com");
    const passes: string[] = [];
    for (let i = 0; i < 4; i++) passes.push(knownCookie(await signInWith("kd-many@example.com", PASSWORD))!);
    for (const pass of passes.slice(0, 3)) {
      for (let i = 0; i < 10; i++) expect((await signInWith("kd-many@example.com", WRONG, pass)).status).toBe(401);
    }
    expect((await signInWith("kd-many@example.com", WRONG, passes[3])).status).toBe(429);
  }, 60_000);

  it("ends the pass when the password changes", async () => {
    await withPassword("kd-change@example.com");
    const old = knownCookie(await signInWith("kd-change@example.com", PASSWORD))!;
    await post("/request-password-reset", { email: "kd-change@example.com" });
    await expect.poll(() => memoryOtpMailer.lastOtp("kd-change@example.com")).toMatch(/^http/);
    const token = new URL(memoryOtpMailer.lastOtp("kd-change@example.com")!).pathname.split("/").pop()!;
    const next = `${PASSWORD}-next`;
    const reset = await post("/reset-password", { token, newPassword: next });
    expect(reset.status).toBe(200);
    const fresh = knownCookie(reset)!;
    await fillPasswordCount("kd-change@example.com");
    expect((await signInWith("kd-change@example.com", next, old)).status).toBe(429);
    expect((await signInWith("kd-change@example.com", next, fresh)).status).toBe(200);
  });

  it("gives the pass only for the same person, and not to a made-up cookie", async () => {
    await withPassword("kd-one@example.com");
    await withPassword("kd-two@example.com");
    const known = knownCookie(await signInWith("kd-one@example.com", PASSWORD))!;
    await fillPasswordCount("kd-two@example.com");
    expect((await signInWith("kd-two@example.com", PASSWORD, known)).status).toBe(429);
    expect((await signInWith("kd-two@example.com", PASSWORD, "relay.known=forged.signature")).status).toBe(429);
  });

  it("gives no pass for a wrong password, or to an admin acting as someone", async () => {
    await withPassword("kd-no@example.com");
    expect(knownCookie(await signInWith("kd-no@example.com", WRONG))).toBeUndefined();
    const admin = await cookieFor("kd-admin@example.com", "admin");
    await insertUser("kd-target@example.com", "user");
    const target = await createAuth(env as Env).api.listUsers({ headers: headersFor(admin), query: { searchValue: "kd-target@example.com", searchField: "email" } });
    const res = await post("/admin/impersonate-user", { userId: target.users[0].id }, admin);
    expect(res.status).toBe(200);
    expect(knownCookie(res)).toBeUndefined();
  });

  it("ends the pass after ninety days", async () => {
    await withPassword("kd-aged@example.com");
    const issued = Date.now();
    const pass = (await issuePass(env as Env, "kd-aged@example.com", issued))!;
    const day = 24 * 60 * 60 * 1000;
    expect(await deviceFor(env as Env, "kd-aged@example.com", pass, issued + 89 * day)).toEqual(expect.any(String));
    expect(await deviceFor(env as Env, "kd-aged@example.com", pass, issued + 91 * day)).toBeNull();
  });
});
