import { parseContent, type EditorContent } from "@foundry/editor/content";
import { fromHtml } from "@foundry/editor/email/from-html";
import { renderEmail } from "@foundry/editor/email/render";
import type { EditorBinding } from "@foundry/editor/server";
import { defaultTheme } from "@foundry/editor/theme";
import { validate } from "@foundry/editor/validate";
import { env as testEnv, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { coreDb } from "../src/db/core/client";
import { address } from "../src/db/core/schema";
import { securityDb } from "../src/db/security/client";
import { app } from "../src/db/security/schema";
import { clientFor } from "../src/do/client";
import { requireActor } from "../src/console/actor";
import type { Env } from "../src/env";
import { addApp } from "../src/services/apps";
import { listTemplateVersions, openTemplateEditor, publishTemplate, restoreTemplateVersion, saveTemplateDraft, testSendTemplate } from "../src/services/template-editor";
import { createTemplate, getTemplate, updateTemplate } from "../src/services/templates";
import { cookieFor, createWorkspace, headersFor, ORIGIN, setActive } from "./console-helpers";
import { applyMigrations, seedVerifiedSender } from "./migrate";

// The editor Worker does not run here, so its own functions stand in for it.
const editor: EditorBinding = {
  fetch: async () => new Response(null, { status: 503 }),
  parse: async (content) => parseContent(content),
  render: renderEmail,
  validate: async (content, variables) => validate(content, variables),
  fromHtml: async (html) => fromHtml(html),
};
const env: Env = { ...testEnv, EDITOR: editor };

beforeAll(async () => {
  await applyMigrations();
  await SELF.fetch(`${ORIGIN}/sign-in`);
}, 120_000);

async function setup(name: string) {
  const cookie = await cookieFor(`${name}@example.com`, "user");
  await setActive(cookie, await createWorkspace(cookie, name));
  const owner = await requireActor(env, headersFor(cookie));
  const { id: appId } = await addApp(env, owner, { name: "Web", slug: "web" });
  return { owner, appId };
}

const paragraph = (text: string): EditorContent => ({
  v: 1,
  surface: "email",
  mode: "visual",
  theme: defaultTheme,
  blocks: [{ id: "a", type: "paragraph", props: {}, content: [{ type: "text", text, styles: {} }], children: [] }],
});
const email = (text: string) => ({ subject: `About ${text}`, previewText: "A look inside", content: paragraph(text) });

describe("template editor", () => {
  it("opens a new template blank and an existing one as its own HTML", async () => {
    const { owner, appId } = await setup("tpl-ed-open");
    const fresh = await createTemplate(env, owner, appId, { name: "New" });
    expect((await openTemplateEditor(env, owner, fresh.id)).value.content).toMatchObject({ mode: "visual", blocks: [] });

    const old = await createTemplate(env, owner, appId, { name: "Old", subject: "Hi", html: "<p>Old</p>", text: "Old" });
    expect(await openTemplateEditor(env, owner, old.id)).toMatchObject({
      unpublished: false,
      value: { subject: "Hi", content: { mode: "code", source: "<p>Old</p>" } },
    });
  });

  it("sends the live email until the draft is published", async () => {
    const { owner, appId } = await setup("tpl-ed-publish");
    const { id } = await createTemplate(env, owner, appId, { name: "Menu", subject: "Old", html: "<p>Old</p>", text: "Old" });
    const { rev } = await saveTemplateDraft(env, owner, id, { rev: 0, value: email("dal") });
    await expect(getTemplate(env, owner, id)).resolves.toMatchObject({ subject: "Old", html: "<p>Old</p>" });
    await expect(openTemplateEditor(env, owner, id)).resolves.toMatchObject({ unpublished: true, value: email("dal") });

    await expect(publishTemplate(env, owner, id, { rev, confirmed: [] })).resolves.toMatchObject({ status: "published" });
    const live = await getTemplate(env, owner, id);
    expect(live.subject).toBe("About dal");
    expect(live.html).toContain("data-relay-preheader");
    expect(live.text).toContain("dal");
    await expect(openTemplateEditor(env, owner, id)).resolves.toMatchObject({ unpublished: false, value: email("dal") });
  });

  it("refuses a save from an older copy, an unknown field and content it cannot read", async () => {
    const { owner, appId } = await setup("tpl-ed-refuse");
    const { id } = await createTemplate(env, owner, appId, { name: "Menu" });
    const { rev } = await saveTemplateDraft(env, owner, id, { rev: 0, value: email("{{nope|x}}") });
    await expect(saveTemplateDraft(env, owner, id, { rev: 0, value: email("late") })).rejects.toThrow("template changed");
    await expect(publishTemplate(env, owner, id, { rev, confirmed: [] })).rejects.toThrow("unknown merge field");
    const newer = { ...email("x"), content: { ...paragraph("x"), v: 2 } as unknown as EditorContent };
    await expect(saveTemplateDraft(env, owner, id, { rev, value: newer })).rejects.toThrow("made in a newer editor");
  });

  it("restores an old version as a draft and leaves the live email alone", async () => {
    const { owner, appId } = await setup("tpl-ed-restore");
    const { id } = await createTemplate(env, owner, appId, { name: "Menu", subject: "First", html: "<p>First</p>", text: "First" });
    const { rev } = await saveTemplateDraft(env, owner, id, { rev: 0, value: email("dal") });
    await publishTemplate(env, owner, id, { rev, confirmed: [] });
    const first = (await listTemplateVersions(env, owner, id)).find((v) => v.reason === "replaced")!;
    const state = await openTemplateEditor(env, owner, id);
    const restored = await restoreTemplateVersion(env, owner, id, { rev: state.rev, versionId: first.id });
    expect(restored.value).toMatchObject({ subject: "First", content: { mode: "code", source: "<p>First</p>" } });
    await expect(getTemplate(env, owner, id)).resolves.toMatchObject({ subject: "About dal" });
  });

  it("opens HTML written through the API after an editor publish", async () => {
    const { owner, appId } = await setup("tpl-ed-api");
    const { id } = await createTemplate(env, owner, appId, { name: "Menu" });
    const { rev } = await saveTemplateDraft(env, owner, id, { rev: 0, value: email("dal") });
    await publishTemplate(env, owner, id, { rev, confirmed: [] });
    await updateTemplate(env, owner, id, { html: "<p>API</p>" });
    expect((await openTemplateEditor(env, owner, id)).value.content).toMatchObject({ mode: "code", source: "<p>API</p>" });
  });

  it("sends a test of the draft only to the signed-in user", async () => {
    const { owner, appId } = await setup("tpl-ed-test");
    const { id } = await createTemplate(env, owner, appId, { name: "Menu", subject: "Live", html: "<p>Live</p>" });
    await saveTemplateDraft(env, owner, id, { rev: 0, value: email("{{contact.first_name}}") });
    await expect(testSendTemplate(env, owner, id)).rejects.toThrow("no_default_sender");

    await seedVerifiedSender(owner.workspaceId, appId, "tpl-ed-test.test");
    const [sender] = await coreDb(env).select({ id: address.id }).from(address).where(eq(address.email, "relay@tpl-ed-test.test"));
    await securityDb(env).update(app).set({ defaultTransactionalAddressId: sender!.id }).where(eq(app.id, appId));
    const { messageId, status } = await testSendTemplate(env, owner, id);
    expect(status).toBe("queued");
    const view = await clientFor(env, owner.workspaceId).getMessage(owner.workspaceId, messageId);
    expect(view).toMatchObject({ toEmail: "tpl-ed-test@example.com", subject: "[Test] About Priya" });
    await expect(getTemplate(env, owner, id)).resolves.toMatchObject({ subject: "Live" });
  });

  it("publishes a Reply-To with the template and refuses one that is not an address", async () => {
    const { owner, appId } = await setup("tpl-ed-reply");
    const { id } = await createTemplate(env, owner, appId, { name: "Menu" });
    const first = await saveTemplateDraft(env, owner, id, { rev: 0, value: { ...email("dal"), replyTo: "help" } });
    await expect(publishTemplate(env, owner, id, { rev: first.rev, confirmed: [] })).rejects.toThrow("reply-to not valid");
    const { rev } = await saveTemplateDraft(env, owner, id, { rev: first.rev, value: { ...email("dal"), replyTo: "Help@example.com" } });
    await publishTemplate(env, owner, id, { rev, confirmed: [] });
    const sent = await clientFor(env, owner.workspaceId).renderTemplate(owner.workspaceId, appId, id, {});
    expect(sent).toMatchObject({ replyTo: "help@example.com" });
  });

  it("keeps another workspace out", async () => {
    const a = await setup("tpl-ed-a");
    const b = await setup("tpl-ed-b");
    const { id } = await createTemplate(env, a.owner, a.appId, { name: "Private" });
    await expect(openTemplateEditor(env, b.owner, id)).rejects.toThrow();
    await expect(saveTemplateDraft(env, b.owner, id, { rev: 0, value: email("x") })).rejects.toThrow();
  });

  it("serves the editor page from the console's own address", async () => {
    const res = await SELF.fetch(`${ORIGIN}/_editor/v1/`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Editor");
    expect(res.headers.get("content-security-policy")).toBe("frame-ancestors 'self'");
  });
});
