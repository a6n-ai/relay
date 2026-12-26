import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { requireActor } from "../src/console/actor";
import { addApp } from "../src/services/apps";
import { createTemplate, getTemplate, updateTemplate } from "../src/services/templates";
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

describe("templates console", () => {
  it("lets a member read but refuses create with 403", async () => {
    const { owner, workspaceId } = await workspaceFor("tpl-role@example.com", "Tpl Role Co");
    const { id: appId } = await addApp(env, owner, { name: "Web", slug: "web" });
    const made = await createTemplate(env, owner, appId, { name: "Welcome" });
    const cookie = await addMember(workspaceId, "tpl-member@example.com", "member");
    const member = await requireActor(env, headersFor(cookie));
    await expect(getTemplate(env, member, made.id)).resolves.toMatchObject({ id: made.id });
    await expect(requireActor(env, headersFor(cookie), { permission: { template: ["write"] }, write: true })).rejects.toMatchObject({ status: 403 });
  });

  it("accepts data.* merge fields and refuses contact fields with 400", async () => {
    const { owner } = await workspaceFor("tpl-merge@example.com", "Tpl Merge Co");
    const { id: appId } = await addApp(env, owner, { name: "Web", slug: "web" });
    const made = await createTemplate(env, owner, appId, { name: "Plan", html: "{{data.plan}}" });
    expect(made).toMatchObject({ html: "{{data.plan}}" });
    await expect(updateTemplate(env, owner, made.id, { text: "{{contact.phone}}" })).rejects.toMatchObject({
      status: 400,
      message: "unknown merge field",
    });
  });

  it("returns 404 for a template id from another workspace", async () => {
    const a = await workspaceFor("tpl-iso-a@example.com", "Tpl Iso A");
    const b = await workspaceFor("tpl-iso-b@example.com", "Tpl Iso B");
    const { id: appB } = await addApp(env, b.owner, { name: "Web", slug: "web" });
    const theirs = await createTemplate(env, b.owner, appB, { name: "B only" });
    await expect(getTemplate(env, a.owner, theirs.id)).rejects.toMatchObject({ status: 404 });
  });
});

describe("template page", () => {
  it("opens a template in the editor, and sends the old address to the new one", async () => {
    const { owner, cookie } = await workspaceFor("tpl-editor-page@example.com", "Tpl Editor Page Co");
    const { id: appId } = await addApp(env, owner, { name: "Web", slug: "web" });
    const made = await createTemplate(env, owner, appId, { name: "Menu" });
    const html = await (await SELF.fetch(`${ORIGIN}/templates/${made.id}`, { headers: { cookie } })).text();
    expect(html).toContain("Publish template");
    // Nothing is live yet in a new, empty template.
    expect(html).toContain(">Draft<");
    expect(html).not.toContain(">Live<");
    for (const [from, to] of [[`/campaigns/templates/${made.id}?appId=${appId}`, `/templates/${made.id}?appId=${appId}`], ["/campaigns/templates", "/templates"], ["/campaigns/templates/new", "/templates/new"]]) {
      const old = await SELF.fetch(`${ORIGIN}${from}`, { headers: { cookie }, redirect: "manual" });
      expect(old.status).toBe(307);
      expect(new URL(old.headers.get("location")!, ORIGIN).pathname + new URL(old.headers.get("location")!, ORIGIN).search).toBe(to);
    }
  });

  it("keeps Intro and Enabled in the content fieldset and Save in the title row", async () => {
    const { owner, cookie } = await workspaceFor("tpl-page@example.com", "Tpl Page Co");
    const { id: appId } = await addApp(env, owner, { name: "Web", slug: "web" });
    const made = await createTemplate(env, owner, appId, { name: "Welcome", event: "welcome", subject: "Hello {{data.plan}}", html: "<p>Hi</p>" });
    const html = await (await SELF.fetch(`${ORIGIN}/templates/${made.id}`, { headers: { cookie } })).text();
    expect(html).not.toMatch(/data-slot="fieldset-title"[^>]*>\s*<h3[^>]*>(Intro|Enabled)</);
    const actions = html.indexOf('data-slot="page-actions"');
    expect(actions).toBeGreaterThan(-1);
    expect(html.slice(actions, html.indexOf('data-slot="card"'))).toContain("Save template");
    expect(html).toContain("Hello sample");
  });
});
