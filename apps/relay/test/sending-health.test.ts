import { env, runInDurableObject } from "cloudflare:test";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { memoryOtpMailer } from "../src/auth/otp-mailer";
import type { SesEventJob } from "../src/core/ses-events";
import { securityDb } from "../src/db/security/client";
import { member, securityAudit, user, workspace } from "../src/db/security/schema";
import { handleSesEventBatch } from "../src/jobs/ses-event-consumer";
import type { Principal } from "../src/services/principal";
import { requestHealthReview, sendingHealth } from "../src/services/sending-health";
import { applyMigrations } from "./migrate";

const PLATFORM = "platform@relay.test";
const testEnv = { ...env, ACCESS_NOTIFY_EMAIL: PLATFORM } as typeof env;

beforeAll(applyMigrations);
afterEach(() => {
  vi.restoreAllMocks();
});

// A workspace with an owner, an admin and a plain member, and `sent` API messages this week.
async function setup(id: string, sent: number) {
  const db = securityDb(env);
  await db.insert(workspace).values({ id, name: `Shop ${id}`, slug: id });
  const people = { owner: `owner@${id}.test`, admin: `admin@${id}.test`, member: `member@${id}.test` };
  for (const [role, email] of Object.entries(people)) {
    await db.insert(user).values({ id: `usr_${id}_${role}`, name: role, email, emailVerified: true });
    await db.insert(member).values({ id: `mem_${id}_${role}`, organizationId: id, userId: `usr_${id}_${role}`, role, createdAt: new Date() });
  }
  const stub = env.CLIENT.get(env.CLIENT.idFromName(id));
  await stub.healthSummary(id);
  await runInDurableObject(stub, (_i, state) => {
    for (let i = 0; i < sent; i++) {
      state.storage.sql.exec("INSERT INTO message (id, app_id, stream, direction, status, created_at, updated_at) VALUES (?, 'app_1', 'marketing', 'out', 'sent', ?, ?)", `m_${i}`, Date.now(), Date.now());
    }
  });
  const p: Principal = { workspaceId: id, appId: null, userId: `usr_${id}_owner`, keyId: null };
  return { stub, people, p };
}

let seq = 0;
async function deliver(workspaceId: string, type: SesEventJob["type"], from: number, to: number) {
  const messages = Array.from({ length: to - from }, (_, i) => ({
    body: { workspaceId, messageId: `m_${from + i}`, sesMessageId: `s_${from + i}`, snsMessageId: `sh-${++seq}`, type, occurredAt: Date.now(), recipients: ["guest@x.com"] } satisfies SesEventJob,
    ack: vi.fn(),
    retry: vi.fn(),
  }));
  await handleSesEventBatch({ messages } as never, testEnv);
  return messages;
}

const mailTo = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.map(([email, , type]) => `${type} ${email}`).sort();

describe("sending health notices", () => {
  it("mails owners, admins and the platform once at the warning, and once more at the hold", async () => {
    const { people } = await setup("hw_levels", 200);
    const send = vi.spyOn(memoryOtpMailer, "send");

    await deliver("hw_levels", "Bounce", 0, 4);
    expect(send).not.toHaveBeenCalled();

    await deliver("hw_levels", "Bounce", 4, 5);
    expect(mailTo(send)).toEqual([`health-warning ${people.admin}`, `health-warning ${people.owner}`, `health-warning ${PLATFORM}`].sort());
    expect(send.mock.calls[0]![1]).toContain("2.50% of recent mail bounced in the workspace Shop hw_levels.");

    await deliver("hw_levels", "Bounce", 5, 7);
    expect(send).toHaveBeenCalledTimes(3);

    await deliver("hw_levels", "Bounce", 7, 10);
    expect(send).toHaveBeenCalledTimes(6);
    expect(mailTo({ mock: { calls: send.mock.calls.slice(3) } })).toEqual([`health-hold ${people.admin}`, `health-hold ${people.owner}`, `health-hold ${PLATFORM}`].sort());
    await deliver("hw_levels", "Bounce", 10, 12);
    expect(send).toHaveBeenCalledTimes(6);
  });

  it("says nothing below 200 messages", async () => {
    await setup("hw_small", 199);
    const send = vi.spyOn(memoryOtpMailer, "send");
    await deliver("hw_small", "Bounce", 0, 30);
    expect(send).not.toHaveBeenCalled();
  });

  it("still settles the events when every mail fails, and tries the notice again on the next bounce", async () => {
    await setup("hw_fail", 200);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const send = vi.spyOn(memoryOtpMailer, "send").mockRejectedValue(new Error("down"));
    const messages = await deliver("hw_fail", "Bounce", 0, 6);
    expect(messages.every((m) => m.ack.mock.calls.length === 1 && m.retry.mock.calls.length === 0)).toBe(true);
    send.mockClear();
    send.mockResolvedValue();
    await deliver("hw_fail", "Bounce", 6, 7);
    expect(send).toHaveBeenCalledTimes(3);
  });
});

describe("sending health review", () => {
  it("lets a held workspace ask once a day, tells the platform, and clears the request when the hold is lifted", async () => {
    const { stub, p } = await setup("hw_review", 200);
    await deliver("hw_review", "Bounce", 0, 10);
    expect(await sendingHealth(testEnv, p)).toMatchObject({ level: "hold", reason: "bounce_rate_high", rates: { bounce: 0.05, complaint: 0 }, reviewAt: null });

    const send = vi.spyOn(memoryOtpMailer, "send");
    await requestHealthReview(testEnv, p);
    await requestHealthReview(testEnv, p);
    expect(mailTo(send)).toEqual([`health-review ${PLATFORM}`]);
    expect((await sendingHealth(testEnv, p)).reviewAt).toBeGreaterThan(0);
    const audits = await securityDb(env).select({ id: securityAudit.id }).from(securityAudit).where(and(eq(securityAudit.action, "workspace.health_review"), eq(securityAudit.workspaceId, "hw_review")));
    expect(audits).toHaveLength(1);

    await stub.setHealthOverride("hw_review", true);
    expect((await sendingHealth(testEnv, p)).reviewAt).toBeNull();
    await expect(requestHealthReview(testEnv, p)).rejects.toThrow("not_on_hold");
  });

  it("refuses a workspace that is not on hold", async () => {
    const { p } = await setup("hw_fine", 1);
    await expect(requestHealthReview(testEnv, p)).rejects.toThrow("not_on_hold");
  });
});
