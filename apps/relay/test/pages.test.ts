import { type Block, type EditorContent, parseContent } from "@foundry/editor/content";
import { fromHtml } from "@foundry/editor/email/from-html";
import { renderEmail } from "@foundry/editor/email/render";
import { PREFERENCES_SLOT } from "@foundry/editor/page";
import type { EditorBinding } from "@foundry/editor/server";
import { defaultTheme } from "@foundry/editor/theme";
import { validate } from "@foundry/editor/validate";
import { env as testEnv, SELF } from "cloudflare:test";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { requireActor } from "../src/console/actor";
import { unsubscribeToken } from "../src/core/unsubscribe";
import { clientFor } from "../src/do/client";
import type { Env } from "../src/env";
import { addApp } from "../src/services/apps";
import { checkPage, listPages, openPage, publishPage, resetPage, savePage } from "../src/services/pages";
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
beforeEach(() => {
  vi.spyOn(testEnv.SEND, "send").mockResolvedValue(undefined as never);
});

const words = (value: string): Block => ({ id: value, type: "paragraph", props: {}, content: [{ type: "text", text: value, styles: {} }], children: [] });
const block = (id: string, type: Block["type"], props: Block["props"]): Block => ({ id, type, props, children: [] });
const choices = block("p", "preferences", { view: "choices" });
const page = (...blocks: Block[]): EditorContent => ({
  v: 1,
  surface: "page",
  mode: "visual",
  theme: { ...defaultTheme, button: { background: "#aa0000", color: "#ffffff", radius: 12 } },
  blocks,
});

async function setup(name: string) {
  const cookie = await cookieFor(`${name}@example.com`, "user");
  const ws = await createWorkspace(cookie, name);
  await setActive(cookie, ws);
  const owner = await requireActor(env, headersFor(cookie));
  const { id: appId } = await addApp(env, owner, { name: "Web", slug: "web" });
  await seedVerifiedSender(ws, appId, `${name}.test`);
  const sent = await clientFor(env, ws).send(ws, {
    appId,
    stream: "marketing",
    from: `relay@${name}.test`,
    to: "a@x.com",
    subject: "News",
    html: "<p>Hi</p>",
    text: "Hi",
  });
  const url = `https://relay.test/u/${await unsubscribeToken(env.UNSUBSCRIBE_SECRET, ws, sent.messageId)}`;
  const press = (action: string) => SELF.fetch(url, { method: "POST", body: new URLSearchParams({ action }) }).then((r) => r.text());
  return { ws, owner, appId, url, open: () => SELF.fetch(url).then((r) => r.text()), press };
}

describe("an app's unsubscribe pages", () => {
  it("start as Relay's own and are live only once published", async () => {
    const { owner, appId, open } = await setup("pages-live");
    expect((await listPages(env, owner, appId)).map((p) => p.status)).toEqual(["default", "default"]);
    const first = await openPage(env, owner, appId, "unsubscribe");
    expect(parseContent(first.content).ok).toBe(true);

    const { rev } = await savePage(env, owner, appId, "unsubscribe", { rev: 0, content: page(words("Sorry to see you go"), choices) });
    expect(await open()).not.toContain("Sorry to see you go");
    await publishPage(env, owner, appId, "unsubscribe", rev);
    expect((await openPage(env, owner, appId, "unsubscribe")).status).toBe("live");

    const html = await open();
    expect(html).toContain("Sorry to see you go");
    expect(html).toContain('value="stop"');
    expect(html).toContain("--bg:#aa0000");
    expect(html).not.toContain(PREFERENCES_SLOT);

    await savePage(env, owner, appId, "unsubscribe", { rev, content: page(words("Not yet"), choices) });
    expect((await openPage(env, owner, appId, "unsubscribe")).status).toBe("draft");
    expect(await open()).toContain("Sorry to see you go");
  });

  it("say what the press did on the success page, and offer Undo", async () => {
    const { owner, appId, press } = await setup("pages-success");
    const content = page(words("Thanks for reading"), block("r", "preferences", { view: "result" }));
    const { rev } = await savePage(env, owner, appId, "success", { rev: 0, content });
    await publishPage(env, owner, appId, "success", rev);
    const stopped = await press("stop");
    expect(stopped).toContain("Thanks for reading");
    expect(stopped).toContain("You are unsubscribed.");
    expect(stopped).toContain('value="undo"');
    const undone = await press("undo");
    expect(undone).toContain("Your last change is undone.");
    expect(undone).not.toContain('value="undo"');
  });

  it("always keep one form, even when it was left out or doubled", async () => {
    const { owner, appId, open } = await setup("pages-form");
    const { rev } = await savePage(env, owner, appId, "unsubscribe", { rev: 0, content: page(words("No form here")) });
    await publishPage(env, owner, appId, "unsubscribe", rev);
    expect((await open()).match(/<form/g)).toHaveLength(1);
    const twice = await savePage(env, owner, appId, "unsubscribe", { rev, content: page(choices, { ...choices, id: "again" }) });
    await publishPage(env, owner, appId, "unsubscribe", twice.rev);
    expect((await open()).match(/<form/g)).toHaveLength(1);
  });

  it("refuse HTML, emails and an older copy", async () => {
    const { owner, appId } = await setup("pages-refuse");
    const save = (content: unknown, rev = 0) => savePage(env, owner, appId, "unsubscribe", { rev, content });
    await expect(save(page(block("h", "html", { code: "<script>1</script>" })))).rejects.toThrow("page not readable");
    await expect(save({ v: 1, surface: "email", mode: "code", theme: defaultTheme, source: "<p>Hi</p>" })).rejects.toThrow("page not readable");
    await save(page(choices));
    await expect(save(page(choices))).rejects.toThrow("page changed");
    await expect(publishPage(env, owner, appId, "unsubscribe", 0)).rejects.toThrow("page changed");
  });

  it("are not published with a picture from another website", async () => {
    const { owner, appId } = await setup("pages-image");
    const at = (src: string) => page(block("i", "picture", { src, alt: "Logo" }), choices);
    const outside = await savePage(env, owner, appId, "unsubscribe", { rev: 0, content: at("https://example.com/logo.png") });
    expect((await checkPage(env, owner, appId, "unsubscribe")).checks).toMatchObject([{ blocking: true, target: { blockId: "i" } }]);
    await expect(publishPage(env, owner, appId, "unsubscribe", outside.rev)).rejects.toThrow("page not ready");
    const ours = await savePage(env, owner, appId, "unsubscribe", { rev: outside.rev, content: at(new URL("/i/logo.png", env.BETTER_AUTH_URL).href) });
    await publishPage(env, owner, appId, "unsubscribe", ours.rev);
  });

  it("go back to Relay's own page, and an old tab cannot bring the old one back", async () => {
    const { owner, appId, open } = await setup("pages-reset");
    const { rev } = await savePage(env, owner, appId, "unsubscribe", { rev: 0, content: page(words("Ours"), choices) });
    await publishPage(env, owner, appId, "unsubscribe", rev);
    await resetPage(env, owner, appId, "unsubscribe", rev);
    expect(await open()).toContain("Unsubscribe from these emails?");
    await expect(savePage(env, owner, appId, "unsubscribe", { rev, content: page(choices) })).rejects.toThrow("page changed");
    await expect(savePage(env, owner, appId, "unsubscribe", { rev: 0, content: page(choices) })).rejects.toThrow("page changed");
  });

  it("belong to one app", async () => {
    const mine = await setup("pages-mine");
    const other = await setup("pages-other");
    await expect(openPage(env, other.owner, mine.appId, "unsubscribe")).rejects.toThrow();
    await expect(savePage(env, other.owner, mine.appId, "unsubscribe", { rev: 0, content: page(choices) })).rejects.toThrow();
  });
});
