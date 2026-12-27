import { env, SELF } from "cloudflare:test";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { requireActor } from "../src/console/actor";
import { coreDb } from "../src/db/core/client";
import { whatsappAccount, whatsappNumber } from "../src/db/core/schema";
import { securityDb } from "../src/db/security/client";
import { member, numberGrant, team, teamMember, user } from "../src/db/security/schema";
import { addApp } from "../src/services/apps";
import { addNumberGrant, addWhatsAppNumber, getNumberAccess, listWhatsAppNumbers, openAccountToken, removeNumberGrant, whatsappAccess } from "../src/services/whatsapp-numbers";
import { addMember, cookieFor, createWorkspace, headersFor, ORIGIN, setActive } from "./console-helpers";
import { applyMigrations } from "./migrate";

const TOKEN = "EAAG-test-token";

beforeAll(async () => {
  vi.spyOn(env.WHATSAPP_EVENTS, "send").mockResolvedValue(undefined as never);
  await applyMigrations();
  await SELF.fetch(`${ORIGIN}/sign-in`);
}, 120_000);

const actorFor = (cookie: string) => requireActor(env, headersFor(cookie));

let seq = 0;
async function setup() {
  const n = ++seq;
  const cookie = await cookieFor(`wa-admin-${n}@example.com`, "admin");
  const workspaceId = await createWorkspace(cookie, `wa-co-${n}`);
  await setActive(cookie, workspaceId);
  const admin = await actorFor(cookie);
  const { id: appId } = await addApp(env, admin, { name: "Web", slug: "web" });
  const add = (k: string) =>
    addWhatsAppNumber(env, admin, { appId, wabaId: `waba-${n}`, phoneNumberId: `pn-${n}-${k}`, phone: `+65912345${n}${k}`, accessToken: TOKEN });
  return { n, admin, appId, workspaceId, add };
}

async function join(workspaceId: string, email: string, role: "owner" | "admin" | "member" | "billing") {
  const actor = await actorFor(await addMember(workspaceId, email, role));
  const [row] = await securityDb(env)
    .select({ id: member.id, userId: user.id })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(and(eq(member.organizationId, workspaceId), eq(user.email, email)));
  return { actor, memberId: row.id, userId: row.userId };
}

describe("WhatsApp number setup", { timeout: 60_000 }, () => {
  it("stores the token encrypted, and opens it only for its own workspace", async () => {
    const t = await setup();
    const { id } = await t.add("1");
    const [row] = await coreDb(env)
      .select({ account: whatsappAccount })
      .from(whatsappNumber)
      .innerJoin(whatsappAccount, eq(whatsappAccount.id, whatsappNumber.accountId))
      .where(eq(whatsappNumber.id, id));
    expect(row.account.tokenEnc).toMatch(/^v1:/);
    expect(row.account.tokenEnc).not.toContain(TOKEN);
    expect(await openAccountToken(env, row.account)).toBe(TOKEN);
    await expect(openAccountToken(env, { ...row.account, workspaceId: "other" })).rejects.toThrow();
  });

  it("adds a second number to the same WhatsApp account", async () => {
    const t = await setup();
    await t.add("1");
    await t.add("2");
    const accounts = await coreDb(env).select().from(whatsappAccount).where(eq(whatsappAccount.workspaceId, t.workspaceId));
    expect(accounts).toHaveLength(1);
  });

  it("refuses anyone but a platform admin, an app of another workspace, and a number or account already in use", async () => {
    const [a, b] = [await setup(), await setup()];
    await a.add("1");
    const input = { appId: a.appId, wabaId: "waba-x", phoneNumberId: "pn-x", phone: "+6590000000", accessToken: TOKEN };
    const owner = await join(a.workspaceId, "wa-owner@example.com", "owner");
    await expect(addWhatsAppNumber(env, owner.actor, input)).rejects.toThrow("forbidden");
    await expect(addWhatsAppNumber(env, b.admin, input)).rejects.toThrow("not found");
    await expect(a.add("1")).rejects.toThrow("whatsapp number in use");
    await expect(addWhatsAppNumber(env, b.admin, { ...input, appId: b.appId, wabaId: `waba-${a.n}` })).rejects.toThrow("whatsapp number in use");
  });

  it("refuses setup without an encryption key", async () => {
    const t = await setup();
    await expect(
      addWhatsAppNumber({ ...env, WHATSAPP_TOKEN_KEY: undefined }, t.admin, { appId: t.appId, wabaId: "w", phoneNumberId: "p", phone: "+6590000001", accessToken: TOKEN }),
    ).rejects.toThrow("whatsapp key not configured");
  });
});

describe("WhatsApp number access", { timeout: 60_000 }, () => {
  it("shows every number to owners and admins, and none to billing even with a grant", async () => {
    const t = await setup();
    const { id } = await t.add("1");
    expect(await whatsappAccess(env, (await join(t.workspaceId, "wa-o2@example.com", "owner")).actor)).toBe("all");
    expect(await whatsappAccess(env, (await join(t.workspaceId, "wa-a2@example.com", "admin")).actor)).toBe("all");
    const billing = await join(t.workspaceId, "wa-b2@example.com", "billing");
    await addNumberGrant(env, t.admin, { numberId: id, memberId: billing.memberId });
    expect(await whatsappAccess(env, billing.actor)).toEqual([]);
  });

  it("lists a workspace's numbers with who they are shared with, for people who manage them", async () => {
    const [t, other] = [await setup(), await setup()];
    const [one, two] = [await t.add("1"), await t.add("2")];
    await other.add("1");
    const m = await join(t.workspaceId, `wa-list-${t.n}@example.com`, "member");
    const billing = await join(t.workspaceId, `wa-list-b-${t.n}@example.com`, "billing");
    const { id: grantId } = await addNumberGrant(env, t.admin, { numberId: one.id, memberId: m.memberId });
    expect((await listWhatsAppNumbers(env, t.admin)).map((n) => [n.id, n.appName, n.status, n.shared])).toEqual([
      [one.id, "Web", "active", 1],
      [two.id, "Web", "active", 0],
    ]);

    const { number, access } = await getNumberAccess(env, t.admin, one.id);
    expect(number.phone).toBe(`+65912345${t.n}1`);
    expect(access.grants).toMatchObject([{ id: grantId, kind: "member", targetId: m.memberId }]);
    // The billing role never sees a number, so it is not offered.
    expect(access.members.map((x) => x.id)).toContain(m.memberId);
    expect(access.members.map((x) => x.id)).not.toContain(billing.memberId);

    await expect(listWhatsAppNumbers(env, m.actor)).rejects.toThrow("forbidden");
    await expect(getNumberAccess(env, m.actor, one.id)).rejects.toThrow("forbidden");
    await expect(getNumberAccess(env, other.admin, one.id)).rejects.toThrow("not found");
  });

  it("shows a number that cannot send as disconnected or off", async () => {
    const t = await setup();
    const { id } = await t.add("1");
    const status = async () => (await listWhatsAppNumbers(env, t.admin))[0]!.status;
    await coreDb(env).update(whatsappAccount).set({ status: "disconnected" }).where(eq(whatsappAccount.workspaceId, t.workspaceId));
    expect(await status()).toBe("disconnected");
    await coreDb(env).update(whatsappNumber).set({ status: "disabled" }).where(eq(whatsappNumber.id, id));
    expect(await status()).toBe("disabled");
  });

  it("shows a member only the numbers granted to them or their team, and removal works at once", async () => {
    const t = await setup();
    const [one, two] = [await t.add("1"), await t.add("2")];
    await t.add("3");
    const m = await join(t.workspaceId, "wa-m3@example.com", "member");
    expect(await whatsappAccess(env, m.actor)).toEqual([]);

    const { id: grantId } = await addNumberGrant(env, t.admin, { numberId: one.id, memberId: m.memberId });
    const [{ id: teamId }] = await securityDb(env).insert(team).values({ name: "Support", organizationId: t.workspaceId }).returning({ id: team.id });
    await securityDb(env).insert(teamMember).values({ teamId, userId: m.userId });
    await addNumberGrant(env, t.admin, { numberId: two.id, teamId });
    expect([...(await whatsappAccess(env, m.actor))].sort()).toEqual([one.id, two.id].sort());

    await removeNumberGrant(env, t.admin, grantId);
    expect(await whatsappAccess(env, m.actor)).toEqual([two.id]);
  });

  it("refuses grants by members, across workspaces, repeated, or without exactly one grantee", async () => {
    const [a, b] = [await setup(), await setup()];
    const { id: numberId } = await a.add("1");
    const inA = await join(a.workspaceId, "wa-m4@example.com", "member");
    const inB = await join(b.workspaceId, "wa-m5@example.com", "member");
    await expect(addNumberGrant(env, inA.actor, { numberId, memberId: inA.memberId })).rejects.toThrow("forbidden");
    await expect(addNumberGrant(env, a.admin, { numberId, memberId: inB.memberId })).rejects.toThrow("not found");
    await expect(addNumberGrant(env, b.admin, { numberId, memberId: inB.memberId })).rejects.toThrow("not found");
    await expect(addNumberGrant(env, a.admin, { numberId })).rejects.toThrow("invalid input");
    const { id: grantId } = await addNumberGrant(env, a.admin, { numberId, memberId: inA.memberId });
    await expect(addNumberGrant(env, a.admin, { numberId, memberId: inA.memberId })).rejects.toThrow("already has access");
    await expect(removeNumberGrant(env, b.admin, grantId)).rejects.toThrow("not found");
    expect(await securityDb(env).select().from(numberGrant).where(eq(numberGrant.id, grantId))).toHaveLength(1);
  });
});
