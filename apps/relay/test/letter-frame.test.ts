import { describe, expect, it } from "vitest";
import { inertLinks, isPlainLetter, letterSrcDoc } from "../src/components/letter-frame";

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
