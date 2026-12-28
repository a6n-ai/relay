import { parseContent, type EditorContent } from "@foundry/editor/content";
import { fromHtml } from "@foundry/editor/email/from-html";
import { renderEmail } from "@foundry/editor/email/render";
import type { EditorBinding } from "@foundry/editor/server";
import { defaultTheme } from "@foundry/editor/theme";
import { validate } from "@foundry/editor/validate";
import { env as testEnv, SELF, runInDurableObject } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { requireActor } from "../src/console/actor";
import { coreDb } from "../src/db/core/client";
import { address } from "../src/db/core/schema";
import { clientFor } from "../src/do/client";
import type { Env } from "../src/env";
import { addApp } from "../src/services/apps";
import { checkCampaign, openCampaignEditor, saveCampaignDraft, undoCampaignConversion } from "../src/services/campaign-editor";
import { createCampaign, getCampaign, scheduleCampaign, testSendCampaign, updateCampaign } from "../src/services/campaigns";
import { createSegment } from "../src/services/segments";
import { publishTemplate, saveTemplateDraft } from "../src/services/template-editor";
import { createTemplate } from "../src/services/templates";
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

const paragraph = (text: string): EditorContent => ({
  v: 1,
  surface: "email",
  mode: "visual",
  theme: defaultTheme,
  blocks: [{ id: "a", type: "paragraph", props: {}, content: [{ type: "text", text, styles: {} }], children: [] }],
});
const email = (text: string) => ({ subject: `About ${text}`, previewText: "", content: paragraph(text) });

async function setup(name: string) {
  const cookie = await cookieFor(`${name}@example.com`, "user");
  await setActive(cookie, await createWorkspace(cookie, name));
  const owner = await requireActor(env, headersFor(cookie));
  const { id: appId } = await addApp(env, owner, { name: "Web", slug: "web" });
  const { id } = await createCampaign(env, owner, appId, { name: "Spring" });
  const store = clientFor(env, owner.workspaceId);
  return { owner, appId, id, store, ws: owner.workspaceId };
}

async function ready(name: string) {
  const t = await setup(name);
  await seedVerifiedSender(t.ws, t.appId, `${name}.test`);
  const list = await createSegment(env, t.owner, t.appId, { name: "Everyone", consentSource: "express_optin" });
  await updateCampaign(env, t.owner, t.id, { fromEmail: `relay@${name}.test`, segmentIds: [list.id] });
  return t;
}

describe("campaign editor", () => {
  it("saves and renders the draft, and refuses a save from an older copy", async () => {
    const { owner, id } = await setup("cmp-ed-save");
    expect(await saveCampaignDraft(env, owner, id, { rev: 0, value: email("dal") })).toEqual({ rev: 1 });
    await expect(saveCampaignDraft(env, owner, id, { rev: 0, value: email("rice") })).rejects.toThrow("campaign changed");
    const open = await openCampaignEditor(env, owner, id);
    expect(open).toMatchObject({ rev: 1, canUndo: false, value: email("dal") });
    expect(open.campaign.html).toContain("dal");
    expect(open.campaign.text).toContain("dal");
  });

  it("schedules what goes out apart from the draft, and unscheduling returns to the draft", async () => {
    const { owner, id, store, ws } = await ready("cmp-ed-sched");
    const { rev } = await saveCampaignDraft(env, owner, id, { rev: 0, value: email("dal") });
    const draftHtml = (await getCampaign(env, owner, id)).html;
    expect(draftHtml).not.toContain("unsubscribe_url");

    expect(await store.scheduleCampaign(ws, id, Date.now() + 3_600_000, "1 Main St")).toEqual({ runSeq: 1 });
    expect((await getCampaign(env, owner, id)).html).toContain("{{unsubscribe_url}}");
    await expect(saveCampaignDraft(env, owner, id, { rev, value: email("rice") })).rejects.toThrow("campaign not editable");
    // Filing a scheduled campaign must not write the sent copy over the draft.
    await updateCampaign(env, owner, id, { tags: ["offer"] });

    await store.unscheduleCampaign(ws, id);
    expect((await getCampaign(env, owner, id)).html).toBe(draftHtml);
    expect((await openCampaignEditor(env, owner, id)).value).toEqual(email("dal"));
  });

  it("saves an unknown field in a draft but does not send it", async () => {
    const { owner, id, store, ws } = await ready("cmp-ed-unknown");
    await saveCampaignDraft(env, owner, id, { rev: 0, value: email("{{contact.shoe_size}}") });
    expect(await store.scheduleCampaign(ws, id, Date.now() + 3_600_000, "1 Main St")).toEqual({ problems: ["unknown_fields"] });
  });

  it("keeps one copy from before a switch, and puts it back", async () => {
    const { owner, id } = await setup("cmp-ed-undo");
    await saveCampaignDraft(env, owner, id, { rev: 0, value: email("dal") });
    const asCode = { subject: "Code", previewText: "", content: { v: 1, surface: "email", mode: "code", source: "<p>x</p>", theme: defaultTheme } as EditorContent };
    await saveCampaignDraft(env, owner, id, { rev: 1, value: asCode, keep: "conversion" });
    await saveCampaignDraft(env, owner, id, { rev: 2, value: { ...asCode, subject: "Code 2" } });
    expect((await openCampaignEditor(env, owner, id)).canUndo).toBe(true);
    expect(await undoCampaignConversion(env, owner, id, 3)).toEqual({ rev: 4, value: email("dal") });
    await expect(undoCampaignConversion(env, owner, id, 4)).rejects.toThrow("nothing to undo");
  });

  it("copies a template's blocks, so later template changes stay out", async () => {
    const { owner, appId } = await setup("cmp-ed-copy");
    const tpl = await createTemplate(env, owner, appId, { name: "Menu" });
    const { rev } = await saveTemplateDraft(env, owner, tpl.id, { rev: 0, value: email("dal") });
    await publishTemplate(env, owner, tpl.id, { rev, confirmed: [] });
    const { id } = await createCampaign(env, owner, appId, { name: "From menu", templateId: tpl.id });
    const next = await saveTemplateDraft(env, owner, tpl.id, { rev: rev + 1, value: email("rice") });
    await publishTemplate(env, owner, tpl.id, { rev: next.rev, confirmed: [] });
    expect((await openCampaignEditor(env, owner, id)).value).toEqual(email("dal"));
  });

  it("opens HTML written through the API, and an open editor cannot save over it", async () => {
    const { owner, id } = await setup("cmp-ed-api");
    await saveCampaignDraft(env, owner, id, { rev: 0, value: email("dal") });
    await updateCampaign(env, owner, id, { html: "<p>API</p>" });
    await expect(saveCampaignDraft(env, owner, id, { rev: 1, value: email("rice") })).rejects.toThrow("campaign changed");
    expect((await openCampaignEditor(env, owner, id)).value.content).toMatchObject({ mode: "visual", blocks: [{ type: "paragraph" }] });
  });

  it("opens an old HTML campaign as blocks, and can put the HTML back", async () => {
    const { owner, id } = await setup("cmp-ed-old");
    const html = '<h1>Dal week</h1><p>Hi {{contact.first_name}}</p><form action="/x"><input name="a"></form>';
    await updateCampaign(env, owner, id, { subject: "Old", html });
    const opened = await openCampaignEditor(env, owner, id);
    expect(opened).toMatchObject({ imported: true, canUndo: false, value: { subject: "Old", content: { mode: "visual" } } });
    // The part that has no block of its own is still there.
    expect(JSON.stringify(opened.value.content)).toContain("<form");
    // Opening changes nothing: the email is still the one that was written.
    expect((await getCampaign(env, owner, id)).html).toBe(html);

    const { rev } = await saveCampaignDraft(env, owner, id, { rev: opened.rev, value: opened.value });
    expect(await openCampaignEditor(env, owner, id)).toMatchObject({ imported: false, canUndo: true });
    const back = await undoCampaignConversion(env, owner, id, rev);
    expect(back.value.content).toMatchObject({ mode: "code", source: html });
    expect((await getCampaign(env, owner, id)).html).toBe(html);
  });

  it("shows a campaign that is no longer a draft exactly as it was written", async () => {
    const { owner, id, store, ws } = await ready("cmp-ed-sent");
    await updateCampaign(env, owner, id, { subject: "Old", html: "<p>Sent</p>", text: "Sent" });
    expect(await store.scheduleCampaign(ws, id, Date.now() + 3_600_000, "1 Main St")).toEqual({ runSeq: 1 });
    const opened = await openCampaignEditor(env, owner, id);
    expect(opened.imported).toBe(false);
    expect(opened.value.content).toMatchObject({ mode: "code" });
  });

  it("still opens an old campaign when it cannot be turned into blocks", async () => {
    const { owner, id } = await setup("cmp-ed-noimport");
    await updateCampaign(env, owner, id, { html: "<p>Old</p>" });
    const broken: Env = { ...env, EDITOR: { ...editor, fromHtml: async () => Promise.reject(new Error("down")) } };
    expect(await openCampaignEditor(broken, owner, id)).toMatchObject({ imported: false, value: { content: { mode: "code", source: "<p>Old</p>" } } });
  });

  it("lets details change while the email is being edited", async () => {
    const { owner, id } = await setup("cmp-ed-details");
    await updateCampaign(env, owner, id, { name: "Summer" });
    await expect(saveCampaignDraft(env, owner, id, { rev: 0, value: email("dal") })).resolves.toEqual({ rev: 1 });
  });

  it("warns about a field with no fallback", async () => {
    const { owner, id } = await setup("cmp-ed-warn");
    await saveCampaignDraft(env, owner, id, { rev: 0, value: email("{{contact.first_name}}") });
    const { checks } = await checkCampaign(env, owner, id);
    expect(checks).toMatchObject([{ id: "missing_fallback", blocking: false, target: { blockId: "a" } }]);
  });

  it("sends the campaign's own Reply-To, and the sender's when it has none", async () => {
    for (const [name, own, expected] of [
      ["cmp-ed-reply", "Help@Example.com", "help@example.com"],
      ["cmp-ed-reply-none", undefined, "sender@example.com"],
    ] as const) {
      const { owner, id, store, ws } = await ready(name);
      await coreDb(env).update(address).set({ replyTo: "sender@example.com" }).where(eq(address.email, `relay@${name}.test`));
      const [segmentId] = (await getCampaign(env, owner, id)).segmentIds;
      await store.addMember(ws, segmentId!, { email: "a@example.com" });
      await saveCampaignDraft(env, owner, id, { rev: 0, value: { ...email("dal"), ...(own ? { replyTo: own } : {}) } });

      const test = await testSendCampaign(env, owner, id);
      expect(await store.getMessage(ws, test.messageId)).toMatchObject({ replyTo: expected });

      const run = await store.scheduleCampaign(ws, id, Date.now(), "1 Main St");
      if ("problems" in run) throw new Error(run.problems.join());
      await store.startCampaign(ws, id, run.runSeq);
      expect(await store.campaignChunk(ws, id, run.runSeq)).toMatchObject({ enqueued: 1 });
      const sent = await runInDurableObject(store, (_instance, state) => state.storage.sql.exec("SELECT reply_to FROM message WHERE campaign_id = ?", id).toArray());
      expect(sent).toEqual([{ reply_to: expected }]);
    }
  });

  it("saves a half-typed Reply-To but does not schedule it", async () => {
    const { owner, id } = await ready("cmp-ed-reply-bad");
    await saveCampaignDraft(env, owner, id, { rev: 0, value: { ...email("dal"), replyTo: "help@" } });
    expect((await checkCampaign(env, owner, id)).checks).toMatchObject([{ id: "reply-to", blocking: true, target: { field: "replyTo" } }]);
    await expect(scheduleCampaign(env, owner, id, Date.now() + 3_600_000)).rejects.toThrow("reply-to not valid");
  });

  it("keeps another workspace out", async () => {
    const a = await setup("cmp-ed-a");
    const b = await setup("cmp-ed-b");
    await expect(openCampaignEditor(env, b.owner, a.id)).rejects.toThrow();
    await expect(saveCampaignDraft(env, b.owner, a.id, { rev: 0, value: email("x") })).rejects.toThrow();
    await expect(undoCampaignConversion(env, b.owner, a.id, 0)).rejects.toThrow();
  });
});
