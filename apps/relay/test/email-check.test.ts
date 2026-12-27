import { env as testEnv } from "cloudflare:test";
import type { EditorContent } from "@foundry/editor/content";
import { parseContent } from "@foundry/editor/content";
import { fromHtml } from "@foundry/editor/email/from-html";
import type { EmailValue } from "@foundry/editor/protocol";
import { renderEmail } from "@foundry/editor/email/render";
import type { EditorBinding } from "@foundry/editor/server";
import { defaultTheme } from "@foundry/editor/theme";
import { validate } from "@foundry/editor/validate";
import { describe, expect, it } from "vitest";
import type { Env } from "../src/env";
import { checkEmail } from "../src/services/email-check";

const editor: EditorBinding = {
  fetch: async () => new Response(null, { status: 503 }),
  parse: async (content) => parseContent(content),
  render: renderEmail,
  validate: async (content, variables) => validate(content, variables),
  fromHtml: async (html) => fromHtml(html),
};
const env: Env = { ...testEnv, EDITOR: editor };

const block = (id: string, text: string) => ({ id, type: "paragraph", props: {}, content: [{ type: "text", text, styles: {} }], children: [] });
const email = (texts: string[], extra: Partial<EmailValue> = {}): EmailValue => ({
  subject: "Menu",
  previewText: "",
  content: { v: 1, surface: "email", mode: "visual", theme: defaultTheme, blocks: texts.map((t, i) => block(`b${i}`, t)) } as EditorContent,
  ...extra,
});

describe("email checks", () => {
  it("finds nothing wrong with a plain email and previews its first words", async () => {
    expect(await checkEmail(env, email(["Dal is back", "Order today"]), { from: "hi@example.com" })).toEqual({
      checks: [],
      inbox: { from: "hi@example.com", subject: "Menu", preview: "Dal is back Order today" },
    });
  });

  it("shows sample details, and the preview text when there is one", async () => {
    const { inbox } = await checkEmail(env, email(["x"], { subject: "Hi {{contact.first_name|there}}", previewText: "For {{contact.first_name|you}}" }), { from: null });
    expect(inbox).toEqual({ from: null, subject: "Hi Priya", preview: "For Priya" });
  });

  it("blocks on unknown fields and says where they are, but lets app data through", async () => {
    const value = email(["fine", "{{contact.shoe}} {{data.total}}"], { subject: "{{nope}}", previewText: "{{contact.hat}}" });
    const { checks } = await checkEmail(env, value, { from: null });
    expect(checks.map(({ id, blocking, target }) => ({ id, blocking, target }))).toEqual(
      expect.arrayContaining([
        { id: "unknown:subject:nope", blocking: true, target: { field: "subject" } },
        { id: "unknown:body:contact.shoe", blocking: true, target: { blockId: "b1" } },
        { id: "unknown:body:contact.hat", blocking: true, target: { field: "previewText" } },
      ]),
    );
    expect(checks).toHaveLength(3);
  });

  it("lists once what some email apps drop from written HTML, with the line", async () => {
    const source = '<p>a</p>\n<div style="box-shadow:0 0 2px #000">b</div>\n<div style="box-shadow:none">c</div>\n<video src="https://x.test/a.mp4"></video>';
    const code = { v: 1, surface: "email", mode: "code", theme: defaultTheme, source } as EditorContent;
    const { checks } = await checkEmail(env, email([], { content: code }), { from: null });
    expect(checks.filter((c) => c.apps)).toMatchObject([
      { blocking: false, text: "box-shadow: not in Outlook, Yahoo! Mail (line 2)", target: { line: 2 } },
      { blocking: false, text: "video: not in Gmail, Outlook, Yahoo! Mail (line 4)", target: { line: 4 } },
    ]);
  });

  it("points at the HTML block inside a visual email", async () => {
    const value = email(["x"]);
    if (value.content.mode === "visual") value.content.blocks.push({ id: "h", type: "html", props: { code: '<div style="display:flex">y</div>' }, children: [] } as never);
    expect((await checkEmail(env, value, { from: null })).checks).toMatchObject([{ id: "app:flex/grid layout", target: { blockId: "h" } }]);
  });

  it("only advises about a missing subject", async () => {
    const { checks } = await checkEmail(env, email(["x"], { subject: " " }), { from: null });
    expect(checks).toMatchObject([{ id: "subject", blocking: false }]);
  });
});
