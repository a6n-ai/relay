import { describe, expect, it } from "vitest";
import { linkifyText } from "../src/shared/linkify";
import { parseMailView } from "../src/components/mail/mail-view-pref";
import { messageText, snippetFromText, splitQuotedText } from "../src/shared/mail-display";

describe("messageText", () => {
  it("prefers the text part", () => {
    expect(messageText({ text: "Hello", htmlSafe: "<p>Other</p>" })).toBe("Hello");
  });

  it("falls back to the visible text of the HTML, without script, style or tags", () => {
    expect(
      messageText({
        text: "  ",
        htmlSafe: '<style>p{}</style><p>Hi &amp; bye</p><script>x()</script><img src="https://t.example/p.gif">',
      }),
    ).toBe("Hi & bye");
  });

  it("keeps paragraphs, line breaks, list items and link targets from HTML", () => {
    const htmlSafe =
      '<div><p>Hello&nbsp;Sam,</p><p>Line one<br>Line two</p><ul><li>First</li><li>Second</li></ul>' +
      '<p><a href="https://x.example/c?t=1">Confirm email</a> or <a href="https://y.example">https://y.example</a></p></div>';
    expect(messageText({ text: null, htmlSafe })).toBe(
      "Hello Sam,\n\nLine one\nLine two\n\n- First\n- Second\n\nConfirm email (https://x.example/c?t=1) or https://y.example",
    );
  });

  it("is empty when there is neither text nor HTML", () => {
    expect(messageText({ text: null, htmlSafe: null })).toBe("");
    expect(messageText({ text: "", htmlSafe: "" })).toBe("");
  });
});

describe("parseMailView", () => {
  it("is text unless the saved choice is mail", () => {
    expect(parseMailView(null)).toBe("text");
    expect(parseMailView("junk")).toBe("text");
    expect(parseMailView("mail")).toBe("mail");
  });
});

describe("splitQuotedText", () => {
  it("returns full text when no quote is present", () => {
    expect(splitQuotedText("Hi, can you check my order?")).toEqual({
      body: "Hi, can you check my order?",
      quoted: null,
    });
  });

  it("folds Gmail-style On ... wrote: attribution and > lines", () => {
    const input = [
      "Thanks. Here is the receipt.",
      "",
      "On Tue, Dec 10, 2026 at 4:08 PM Sam Carter <sam@example.com> wrote:",
      "> Hi, my order was due on Tuesday.",
      "> Can you check?",
    ].join("\n");
    expect(splitQuotedText(input)).toEqual({
      body: "Thanks. Here is the receipt.",
      quoted: [
        "On Tue, Dec 10, 2026 at 4:08 PM Sam Carter <sam@example.com> wrote:",
        "> Hi, my order was due on Tuesday.",
        "> Can you check?",
      ].join("\n"),
    });
  });

  it("folds wrapped two-line On ... wrote: headers", () => {
    const input = [
      "Got it!",
      "",
      "On Tue, Dec 10, 2026 Sam Carter",
      "<sam@example.com> wrote:",
      "> Earlier message",
    ].join("\n");
    expect(splitQuotedText(input)).toEqual({
      body: "Got it!",
      quoted: ["On Tue, Dec 10, 2026 Sam Carter", "<sam@example.com> wrote:", "> Earlier message"].join("\n"),
    });
  });

  it("folds trailing > blocks and Outlook dividers", () => {
    expect(splitQuotedText("Sounds good.\n\n> See you then.")).toEqual({
      body: "Sounds good.",
      quoted: "> See you then.",
    });
    expect(
      splitQuotedText("Will do.\r\n\r\n-----Original Message-----\r\nFrom: Sam <sam@example.com>\r\nSent: Tue\r\nSubject: Hi"),
    ).toEqual({
      body: "Will do.",
      quoted: "-----Original Message-----\nFrom: Sam <sam@example.com>\nSent: Tue\nSubject: Hi",
    });
    expect(
      splitQuotedText("See below.\n\nFrom: Sam <sam@example.com>\nSent: Tue, Dec 10\nTo: support@example.com\nSubject: Hi\n\nBody"),
    ).toEqual({
      body: "See below.",
      quoted: "From: Sam <sam@example.com>\nSent: Tue, Dec 10\nTo: support@example.com\nSubject: Hi\n\nBody",
    });
  });

  it("keeps inline replies and quote-only messages intact", () => {
    const inline = "> Question 1\nAnswer 1";
    expect(splitQuotedText(inline)).toEqual({ body: inline, quoted: null });
    const quoteOnly = "> Just a quote";
    expect(splitQuotedText(quoteOnly)).toEqual({ body: quoteOnly, quoted: null });
  });

  it("builds a clean single-line snippet without quoted history", () => {
    expect(snippetFromText("Thanks!\n\nOn Mon, Sam wrote:\n> Old text")).toBe("Thanks!");
  });
});

describe("linkifyText", () => {
  it("detects http and https links and trims trailing punctuation", () => {
    expect(linkifyText("Check https://relay.a6n.ai/docs.")).toEqual([
      { kind: "text", text: "Check " },
      { kind: "link", text: "https://relay.a6n.ai/docs", href: "https://relay.a6n.ai/docs" },
      { kind: "text", text: "." },
    ]);
    expect(linkifyText("(see http://example.com/a?b=1, and https://en.wikipedia.org/wiki/Foo_(bar))")).toEqual([
      { kind: "text", text: "(see " },
      { kind: "link", text: "http://example.com/a?b=1", href: "http://example.com/a?b=1" },
      { kind: "text", text: ", and " },
      { kind: "link", text: "https://en.wikipedia.org/wiki/Foo_(bar)", href: "https://en.wikipedia.org/wiki/Foo_(bar)" },
      { kind: "text", text: ")" },
    ]);
  });

  it("ignores non-http schemes and malformed URLs", () => {
    const text = "Ignore javascript:alert(1) and data:text/html,hi and https://";
    expect(linkifyText(text)).toEqual([{ kind: "text", text }]);
  });
});
