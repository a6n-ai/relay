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

  it("leaves an empty body empty, so it is still reported as missing", () => {
    expect(withFooter({ html: " ", text: "" })).toEqual({ html: " ", text: "" });
  });
});
