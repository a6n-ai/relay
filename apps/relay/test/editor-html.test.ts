import { describe, expect, it } from "vitest";
import { canEditVisually, htmlToPlain, startsVisual } from "../src/components/editor/html";

describe("canEditVisually", () => {
  it("accepts empty content and what the editor itself writes", () => {
    expect(canEditVisually("")).toBe(true);
    expect(canEditVisually("<p>Hi <strong>{{contact.first_name}}</strong></p><ul><li>a</li></ul><blockquote><p>q</p></blockquote>")).toBe(true);
    expect(canEditVisually('<p><a target="_blank" rel="noopener noreferrer nofollow" href="https://a.co">a</a></p>')).toBe(true);
  });

  it("refuses layout and styling the editor would drop", () => {
    expect(canEditVisually("<table><tr><td>a</td></tr></table>")).toBe(false);
    expect(canEditVisually('<p style="color:red">a</p>')).toBe(false);
    expect(canEditVisually('<div class="x">a</div>')).toBe(false);
    expect(canEditVisually("<style>p{}</style><p>a</p>")).toBe(false);
    expect(canEditVisually('<p><img src="https://a.co/i.png"></p>')).toBe(false);
    expect(canEditVisually("<!-- note --><p>a</p>")).toBe(false);
    expect(canEditVisually('<p><a href="https://a.co" style="x">a</a></p>')).toBe(false);
  });
});

describe("htmlToPlain", () => {
  it("keeps paragraphs, segments and where a link goes", () => {
    const html = '<p>Hello <strong>Sam</strong> &amp; co</p><ul><li>one</li><li>two</li></ul><p>Read <a href="https://a.co/x">the guide</a></p>';
    expect(htmlToPlain(html)).toBe("Hello Sam & co\n\n- one\n- two\n\nRead the guide (https://a.co/x)");
  });

  it("writes a list the way the editor builds it, item paragraphs inside", () => {
    expect(htmlToPlain("<ul><li><p>one</p></li><li><p>two</p></li></ul><p>end</p>")).toBe("- one\n- two\n\nend");
  });

  it("shows a bare link once and keeps merge fields", () => {
    expect(htmlToPlain('<p><a href="https://a.co">https://a.co</a></p>')).toBe("https://a.co");
    expect(htmlToPlain('<p><a href="{{unsubscribe_url}}">Unsubscribe</a></p>')).toBe("Unsubscribe ({{unsubscribe_url}})");
  });

  it("turns line breaks into new lines and quotes into quoted lines", () => {
    expect(htmlToPlain("<p>a<br>b</p><blockquote><p>q</p></blockquote>")).toBe("a\nb\n\n> q");
  });
});

describe("startsVisual", () => {
  it("opens new content, and content the editor can show with its own plain text, in the editor", () => {
    expect(startsVisual("", "")).toBe(true);
    expect(startsVisual("<p>Hi</p>", "Hi")).toBe(true);
  });

  it("keeps layout, and a plain-text part someone wrote by hand, as HTML so nothing is rewritten", () => {
    expect(startsVisual("<table><tr><td>Hi</td></tr></table>", "Hi")).toBe(false);
    expect(startsVisual("<p>Hi</p>", "A different text part")).toBe(false);
  });
});
