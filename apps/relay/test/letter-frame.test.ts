import { describe, expect, it } from "vitest";
import { HEIGHT_SCRIPT, HEIGHT_SCRIPT_HASH, inertLinks, isPlainLetter, letterSrcDoc } from "../src/components/letter-frame";

const CSP = /^<meta http-equiv="Content-Security-Policy" content="([^"]*)">/;
const policy = (doc: string) => doc.match(CSP)?.[1] ?? "";
const directive = (csp: string, name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";

describe("letterSrcDoc", () => {
  it("puts the policy first and the letter after it", () => {
    const doc = letterSrcDoc("<p>hi</p>", true);
    expect(policy(doc)).not.toBe("");
    expect(doc.endsWith("<p>hi</p>")).toBe(true);
  });

  it.each([true, false])("never allows scripts, frames, forms or media (block=%s)", (block) => {
    const csp = policy(letterSrcDoc("x", block));
    expect(directive(csp, "default-src")).toBe("default-src 'none'");
    expect(csp).not.toContain("script-src");
    expect(directive(csp, "frame-src")).toBe("frame-src 'none'");
    expect(directive(csp, "form-action")).toBe("form-action 'none'");
    expect(directive(csp, "media-src")).toBe("media-src 'none'");
  });

  it("allows no remote load when remote images are blocked", () => {
    expect(policy(letterSrcDoc("x", true))).not.toMatch(/https?:/);
  });

  it("allows https images, styles and fonts, and nothing plain http, when remote images are shown", () => {
    const csp = policy(letterSrcDoc("x", false));
    for (const d of ["img-src", "style-src", "font-src"]) expect(directive(csp, d)).toContain("https:");
    expect(csp).not.toMatch(/\shttp:/);
  });

  it("sets a light sans default style and caps images and wide blocks to the frame width", () => {
    const doc = letterSrcDoc("<p>hi</p>", true);
    expect(doc).toContain("background:#fff;color:#111");
    expect(doc).toContain("sans-serif");
    expect(doc).toContain("max-width:100%");
    expect(doc).toContain("overflow-y:hidden");
  });
});

describe("inertLinks", () => {
  it("drops every link target, so a draft link cannot load inside the preview", () => {
    const html = `<a href="https://a.test" target="_self">1</a><a/target='_top' href="https://b.test">2</a><area TARGET=_self>`;
    expect(inertLinks(html)).toBe(`<a href="https://a.test">1</a><a href="https://b.test">2</a><area>`);
  });
});

describe("isPlainLetter", () => {
  it("is true only for mail with no layout or styling of its own", () => {
    expect(isPlainLetter('<p>Set your password:</p><p><a href="https://a.test/x">Set password</a></p>')).toBe(true);
    for (const designed of ["<table><tr><td>x</td></tr></table>", '<img src="data:,">', "<style>p{}</style>", '<p style="color:red">x</p>', '<body bgcolor="#000">x</body>']) {
      expect(isPlainLetter(designed), designed).toBe(false);
    }
  });

  it("gives designed mail a sans default instead of the browser's serif", () => {
    expect(letterSrcDoc("x", true)).toContain("sans-serif");
  });
});

describe("height script", () => {
  it("is the one script the measured frame allows, and its hash matches", async () => {
    const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(HEIGHT_SCRIPT)));
    expect(HEIGHT_SCRIPT_HASH).toBe(`sha256-${btoa(String.fromCharCode(...bytes))}`);
    const doc = letterSrcDoc("<p>hi</p>", true, true);
    expect(directive(policy(doc), "script-src")).toBe(`script-src '${HEIGHT_SCRIPT_HASH}'`);
    expect(doc).toContain(`<script>${HEIGHT_SCRIPT}</script>`);
  });
});
