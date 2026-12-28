import { parseContent, type EditorContent } from "@foundry/editor/content";
import { fromHtml } from "@foundry/editor/email/from-html";
import { renderEmail } from "@foundry/editor/email/render";
import { defaultTheme } from "@foundry/editor/theme";
import { validate } from "@foundry/editor/validate";
import { createExecutionContext, env as testEnv } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { securityDb } from "../src/db/security/client";
import { app, member, user, workspace } from "../src/db/security/schema";
import type { Env } from "../src/env";
import { RelayRpc } from "../src/rpc/relay-rpc";
import { createApiKey } from "../src/services/api-keys";
import { applyMigrations, seedVerifiedSender } from "./migrate";

const env: Env = {
  ...testEnv,
  // The editor Worker does not run here, so its own functions stand in for it.
  EDITOR: {
    fetch: async () => new Response(null, { status: 503 }),
    parse: async (content) => parseContent(content),
    render: renderEmail,
    validate: async (content, variables) => validate(content, variables),
    fromHtml: async (html) => fromHtml(html),
  },
};

beforeAll(async () => {
  await applyMigrations();
});

async function seed(slug: string) {
  const db = securityDb(env);
  const [ws] = await db.insert(workspace).values({ name: slug, slug }).returning();
  const [owner] = await db.insert(user).values({ name: slug, email: `${slug}@owner.test` }).returning();
  await db.insert(member).values({ organizationId: ws.id, userId: owner.id, role: "owner" });
  const [app1] = await db.insert(app).values({ workspaceId: ws.id, name: "one", slug: "one" }).returning();
  const [app2] = await db.insert(app).values({ workspaceId: ws.id, name: "two", slug: "two" }).returning();
  const key1 = (await createApiKey(env, { workspaceId: ws.id, appId: app1.id, name: "k1" })).secret;
  const key2 = (await createApiKey(env, { workspaceId: ws.id, appId: app2.id, name: "k2" })).secret;
  const rpc = new RelayRpc(createExecutionContext(), env);
  const { id } = await rpc.createCampaign(key1, { name: "Spring" });
  return { rpc, key1, key2, id, ws: ws.id, app1: app1.id };
}

const content: EditorContent = {
  v: 1,
  surface: "email",
  mode: "visual",
  theme: defaultTheme,
  blocks: [{ id: "a", type: "paragraph", props: {}, content: [{ type: "text", text: "Dal is back", styles: {} }], children: [] }],
};
const value = { subject: "Dal", previewText: "This week", content };
const refused = (call: Promise<unknown>) => call.then(() => "ok", (e: Error) => e.message);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

describe("the email editor in a connected app", () => {
  it("saves a design and opens the same one again", async () => {
    const { rpc, key1, id } = await seed("rpc-ed-save");
    expect(await rpc.saveCampaignDraft(key1, id, { rev: 0, value })).toEqual({ rev: 1 });
    expect(await rpc.openCampaignEditor(key1, id)).toMatchObject({ rev: 1, imported: false, value });
    expect((await rpc.getCampaign(key1, id)).html).toContain("Dal is back");
    expect(await refused(rpc.saveCampaignDraft(key1, id, { rev: 0, value }))).toBe("campaign changed");
    expect((await rpc.checkCampaign(key1, id)).checks).toEqual(expect.any(Array));
  });

  it("opens an old HTML campaign as blocks and puts the HTML back", async () => {
    const { rpc, key1, id } = await seed("rpc-ed-old");
    await rpc.updateCampaign(key1, id, { subject: "Old", html: "<h1>Old</h1>" });
    const opened = await rpc.openCampaignEditor(key1, id);
    expect(opened).toMatchObject({ imported: true, value: { content: { mode: "visual" } } });
    const { rev } = await rpc.saveCampaignDraft(key1, id, { rev: opened.rev, value: opened.value });
    expect((await rpc.undoCampaignConversion(key1, id, rev)).value.content).toMatchObject({ mode: "code", source: "<h1>Old</h1>" });
  });

  it("starts from a template and stores images", async () => {
    const { rpc, key1 } = await seed("rpc-ed-parts");
    const template = await rpc.createTemplate(key1, { name: "Menu", subject: "Menu", html: "<p>Menu</p>", text: "Menu" });
    expect(await rpc.templateEmail(key1, template.id)).toMatchObject({ subject: "Menu" });
    expect((await rpc.uploadImage(key1, PNG.buffer)).url).toMatch(/\/i\/[0-9a-f]{32}\.png$/);
    expect(await refused(rpc.uploadImage(key1, new TextEncoder().encode("<svg/>").buffer as ArrayBuffer))).toBe("not an image");
  });

  it("sends a test to the one address it is given", async () => {
    const { rpc, key1, id, ws, app1 } = await seed("rpc-ed-test");
    await seedVerifiedSender(ws, app1, "rpc-ed-test.test");
    await rpc.updateCampaign(key1, id, { fromEmail: "relay@rpc-ed-test.test" });
    await rpc.saveCampaignDraft(key1, id, { rev: 0, value });
    expect((await rpc.testCampaign(key1, id, "staff@rpc-ed-test.test")).status).not.toBe("failed");
    expect(await refused(rpc.testCampaign(key1, id, "a@x.test, b@x.test"))).not.toBe("ok");
  });

  it("refuses another app's key for every call", async () => {
    const { rpc, key1, key2, id } = await seed("rpc-ed-other");
    const template = await rpc.createTemplate(key1, { name: "Menu", subject: "Menu", html: "<p>Menu</p>", text: "Menu" });
    const calls = [
      rpc.openCampaignEditor(key2, id),
      rpc.saveCampaignDraft(key2, id, { rev: 0, value }),
      rpc.undoCampaignConversion(key2, id, 0),
      rpc.checkCampaign(key2, id),
      rpc.testCampaign(key2, id, "staff@x.test"),
      rpc.templateEmail(key2, template.id),
    ];
    expect(await Promise.all(calls.map(refused))).toEqual(calls.map(() => "not found"));
    expect(await refused(rpc.uploadImage("rk_nope", PNG.buffer))).toBe("unauthorized");
  });
});
