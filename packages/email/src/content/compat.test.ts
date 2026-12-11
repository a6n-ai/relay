import { describe, expect, it } from "vitest";
import { lintEmailHtml } from "./compat";

describe("lintEmailHtml", () => {
  it("flags css common email clients drop, with 1-based lines", () => {
    expect(lintEmailHtml('<p>a</p>\n<div style="border-radius:4px">b</div>')).toEqual([{ line: 2, property: "border-radius", clients: "Outlook" }]);
  });
  it("is quiet on plain html", () => {
    expect(lintEmailHtml('<p style="color:#000">a</p>')).toEqual([]);
  });
});
