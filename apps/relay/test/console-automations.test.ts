import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { requireActor } from "../src/console/actor";
import { addApp } from "../src/services/apps";
import { createAutomation, listAutomations } from "../src/services/automations";
import { clientFor } from "../src/do/client";
import { createSegment } from "../src/services/segments";
import { createTemplate } from "../src/services/templates";
import { addMember, cookieFor, createWorkspace, headersFor, ORIGIN, setActive } from "./console-helpers";
import { applyMigrations } from "./migrate";

beforeAll(async () => {
  await applyMigrations();
  await SELF.fetch(`${ORIGIN}/sign-in`);
}, 120_000);

async function workspaceFor(email: string, name: string) {
  const cookie = await cookieFor(email, "user");
  const workspaceId = await createWorkspace(cookie, name);
  await setActive(cookie, workspaceId);
  const owner = await requireActor(env, headersFor(cookie));
  return { workspaceId, owner, cookie };
}

const input = { name: "Welcome", segmentId: "ctl_none", templateId: "tpl_none", fromEmail: "relay@a6n.ai", delayHours: 0 };

describe("automations console", () => {
  it("lists automations as entity rows, with a switch only for senders", async () => {
    const { owner, workspaceId, cookie } = await workspaceFor("aut-rows@example.com", "Aut Rows Co");
    const { id: appId } = await addApp(env, owner, { name: "Web", slug: "web" });
    const list = await createSegment(env, owner, appId, { name: "Joiners", consentSource: "express_optin" });
    const template = await createTemplate(env, owner, appId, { name: "Hello", subject: "s", html: "<p>x</p>", text: "x" });
    await clientFor(env, workspaceId).createAutomation(workspaceId, appId, { ...input, segmentId: list.id, templateId: template.id });
    const member = await addMember(workspaceId, "aut-rows-member@example.com", "member");
    const page = async (as: string) => (await SELF.fetch(`${ORIGIN}/campaigns/automations?appId=${appId}`, { headers: { cookie: as } })).text();

    const html = await page(cookie);
    expect(html).toContain('data-slot="entity-list"');
    expect(html).not.toContain("<table");
    for (const text of ["Welcome", "Joiners", "Right away", "Hello", "0 waiting", 'role="switch"']) expect(html).toContain(text);

    const readOnly = await page(member);
    expect(readOnly).toContain("Welcome");
    expect(readOnly).not.toContain('role="switch"');
    expect(readOnly).not.toContain("Welcome actions");
  });

  it("lets a member read automations and refuses a create with 403", async () => {
    const { owner, workspaceId } = await workspaceFor("aut-role@example.com", "Aut Role Co");
    const { id: appId } = await addApp(env, owner, { name: "Web", slug: "web" });
    const cookie = await addMember(workspaceId, "aut-member@example.com", "member");
    const member = await requireActor(env, headersFor(cookie));
    expect(await listAutomations(env, member, appId)).toEqual([]);
    await expect(requireActor(env, headersFor(cookie), { permission: { campaign: ["send"] }, write: true })).rejects.toMatchObject({ status: 403 });
  });

  it("refuses a sender that is not verified in the app with 400 and creates nothing", async () => {
    const { owner } = await workspaceFor("aut-sender@example.com", "Aut Sender Co");
    const { id: appId } = await addApp(env, owner, { name: "Web", slug: "web" });
    await expect(createAutomation(env, owner, appId, input)).rejects.toMatchObject({ status: 400, message: "sender not verified" });
    expect(await listAutomations(env, owner, appId)).toEqual([]);
  });
});
