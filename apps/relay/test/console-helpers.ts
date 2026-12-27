import { env, SELF } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { expect, vi } from "vitest";
import { securityDb } from "../src/db/security/client";
import { member, user } from "../src/db/security/schema";
import { memoryOtpMailer } from "../src/auth/otp-mailer";
import { newId } from "../src/shared/ids";
import type { LiveTopic } from "../src/shared/live";
import { type OrgRole } from "../src/shared/roles";

export const ORIGIN = "http://localhost";
export const BASE = `${ORIGIN}/api/auth`;
export const json = { "content-type": "application/json" };
export const headersFor = (cookie: string) => new Headers({ cookie });
const db = securityDb(env);

export async function insertUser(email: string, role: "user" | "admin"): Promise<void> {
  await db.insert(user).values({ id: newId("usr"), name: email, email, role });
}

// Each helper call gets its own client IP, so the per-IP OTP limit never trips across tests.
let ipSeq = 0;
export function freshIp(): Record<string, string> {
  ipSeq += 1;
  return { "cf-connecting-ip": `10.0.${Math.floor(ipSeq / 250)}.${(ipSeq % 250) + 1}` };
}

// `to` is where the code is mailed: a mailbox user gets it at the recovery address.
export async function sendOtp(email: string, to = email): Promise<string> {
  const before = memoryOtpMailer.lastOtp(to);
  const sent = await SELF.fetch(`${BASE}/email-otp/send-verification-otp`, {
    method: "POST",
    headers: { ...json, ...freshIp() },
    body: JSON.stringify({ email, type: "sign-in" }),
  });
  expect(sent.status).toBe(200);
  // The mail goes out after the response, so wait for a new code, not the previous one.
  await expect.poll(() => memoryOtpMailer.lastOtp(to)).toMatch(/^\d{6}$/);
  await expect.poll(() => memoryOtpMailer.lastOtp(to) !== before).toBe(true);
  return memoryOtpMailer.lastOtp(to) as string;
}

export async function signIn(email: string, to = email): Promise<string> {
  const otp = await sendOtp(email, to);
  const res = await SELF.fetch(`${BASE}/sign-in/email-otp`, {
    method: "POST",
    headers: { ...json, ...freshIp() },
    body: JSON.stringify({ email, otp }),
  });
  expect(res.status).toBe(200);
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}

export async function cookieFor(email: string, role: "user" | "admin"): Promise<string> {
  await insertUser(email, role);
  return signIn(email);
}

export async function createWorkspace(cookie: string, slug: string): Promise<string> {
  const res = await SELF.fetch(`${BASE}/organization/create`, {
    method: "POST",
    headers: { ...json, cookie, origin: ORIGIN },
    body: JSON.stringify({ name: slug, slug }),
  });
  expect(res.status).toBe(200);
  return ((await res.json()) as { id: string }).id;
}

export async function setActive(cookie: string, workspaceId: string): Promise<void> {
  const res = await SELF.fetch(`${BASE}/organization/set-active`, {
    method: "POST",
    headers: { ...json, cookie, origin: ORIGIN },
    body: JSON.stringify({ organizationId: workspaceId }),
  });
  expect(res.status).toBe(200);
}

// Creates the user, adds the member row directly, and returns a cookie whose active workspace is workspaceId.
export async function addMember(workspaceId: string, email: string, role: OrgRole): Promise<string> {
  await insertUser(email, "user");
  const [u] = await db.select().from(user).where(eq(user.email, email));
  await db.insert(member).values({ organizationId: workspaceId, userId: u.id, role });
  const cookie = await signIn(email);
  await setActive(cookie, workspaceId);
  return cookie;
}

export const connectLive = (topic: LiveTopic, cookie: string, headers: Record<string, string> = {}) =>
  SELF.fetch(`${ORIGIN}/api/console/live/${topic}`, { headers: { cookie, upgrade: "websocket", origin: ORIGIN, ...headers } });

// An open page. `next` waits for word of a change and forgets what came before.
export async function openLive(topic: LiveTopic, cookie: string) {
  const res = await connectLive(topic, cookie);
  expect(res.status).toBe(101);
  const socket = res.webSocket!;
  const heard: unknown[] = [];
  socket.addEventListener("message", (e) => void heard.push(e.data));
  socket.accept();
  return { socket, heard, next: (what: LiveTopic = topic) => vi.waitFor(() => expect(heard.splice(0)).toContain(what), 3_000) };
}
