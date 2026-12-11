import { describe, expect, it } from "vitest";
import { linkifyText } from "../src/shared/linkify";
import { shouldRenderAsBubble, snippetFromText, splitQuotedText } from "../src/shared/mail-display";

describe("shouldRenderAsBubble", () => {
  it("renders plain text mail as a bubble", () => {
    expect(shouldRenderAsBubble({ htmlSafe: null, text: "Hello there" })).toBe(true);
  });

  it("renders HTML without tables or images as a bubble", () => {
    expect(
      shouldRenderAsBubble({
        htmlSafe: "<p>Hi Sam,</p><p>Your order leaves today.</p>",
        text: "Hi Sam,\nYour order leaves today.",
      }),
    ).toBe(true);
  });

  it("renders escaped table tags in text as a bubble", () => {
    expect(
      shouldRenderAsBubble({
        htmlSafe: "<p>Use &lt;table&gt; for layout.</p>",
        text: "Use <table> for layout.",
      }),
    ).toBe(true);
  });

  it("renders HTML with a table or image as a card", () => {
    expect(
      shouldRenderAsBubble({
        htmlSafe: "<table><tr><td>Invoice</td></tr></table>",
        text: "Invoice",
      }),
    ).toBe(false);
    expect(
      shouldRenderAsBubble({
        htmlSafe: '<p>Receipt</p><img src="data:image/png;base64,AAA">',
        text: "Receipt",
      }),
    ).toBe(false);
    expect(
      shouldRenderAsBubble({
        htmlSafe: "<p>Receipt</p><img>",
        text: "Receipt",
        blockedRemote: 1,
      }),
    ).toBe(false);
  });

  it("falls back to a card when HTML has no text part", () => {
    expect(shouldRenderAsBubble({ htmlSafe: "<p>Only HTML</p>", text: "" })).toBe(false);
    expect(shouldRenderAsBubble({ htmlSafe: "<p>Only HTML</p>", text: null })).toBe(false);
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
