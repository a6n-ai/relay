import { describe, expect, it } from "vitest";
import { withFooter } from "./footer";

const UNSUB = /\{\{unsubscribe_url\}\}/g;
const ADDRESS = /\{\{postal_address\}\}/g;

describe("withFooter", () => {
  it("adds the unsubscribe link and postal address to both bodies, inside the page", () => {
    const out = withFooter({ html: "<html><body><p>Hi</p></body></html>", text: "Hi" });
    expect(out.html.match(UNSUB)).toHaveLength(1);
    expect(out.html.match(ADDRESS)).toHaveLength(1);
    expect(out.html).toMatch(/Unsubscribe<\/a>[\s\S]*<\/body><\/html>$/);
    expect(out.text).toBe("Hi\n\n--\n{{postal_address}}\nUnsubscribe: {{unsubscribe_url}}");
  });

  it("adds only what is missing, once", () => {
    const own = withFooter({ html: '<a href="{{ unsubscribe_url }}">Leave</a>', text: "{{ unsubscribe_url }}" });
    expect(own.html).not.toContain(">Unsubscribe<");
    expect(own.html.match(ADDRESS)).toHaveLength(1);
    expect(withFooter(own)).toEqual(own);
  });

  it("says why the person got it and who sent it", () => {
    const out = withFooter({ html: "<p>Hi</p>", text: "Hi" }, "Tom & Co");
    expect(out.html).toContain("You're receiving this because you subscribed to updates from Tom &amp; Co.<br/>Tom &amp; Co · {{postal_address}}<br/><a ");
    expect(out.text).toBe("Hi\n\n--\nYou're receiving this because you subscribed to updates from Tom & Co.\nTom & Co · {{postal_address}}\nUnsubscribe: {{unsubscribe_url}}");
  });

  it("goes where the email marks it, in that spot's own style", () => {
    const out = withFooter({ html: "<table><tr><td>{{ footer }}</td></tr></table><p>end</p>", text: "Hi\n{{footer}}\nend" }, "Grab");
    expect(out.html).toContain('<td>You\'re receiving this because you subscribed to updates from Grab.<br/>Grab · {{postal_address}}<br/><a href="{{unsubscribe_url}}" style="color:inherit;text-decoration:underline">Unsubscribe</a></td>');
    expect(out.html.endsWith("<p>end</p>")).toBe(true);
    expect(out.text).toBe("Hi\nYou're receiving this because you subscribed to updates from Grab.\nGrab · {{postal_address}}\nUnsubscribe: {{unsubscribe_url}}\nend");
    expect(withFooter(out, "Grab")).toEqual(out);
  });

  it("drops the mark when the email already has both fields", () => {
    const body = "{{unsubscribe_url}} {{postal_address}}{{footer}}";
    expect(withFooter({ html: body, text: body })).toEqual({ html: "{{unsubscribe_url}} {{postal_address}}", text: "{{unsubscribe_url}} {{postal_address}}" });
  });

  it("leaves an empty body empty, so it is still reported as missing", () => {
    expect(withFooter({ html: " ", text: "" })).toEqual({ html: " ", text: "" });
  });
});
