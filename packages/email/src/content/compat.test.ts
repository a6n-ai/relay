import { describe, expect, it } from "vitest";
import { lintEmailHtml } from "./compat";

describe("lintEmailHtml", () => {
  it("flags css common email clients drop, with 1-based lines", () => {
    expect(lintEmailHtml('<p>a</p>\n<div style="border-radius:4px">b</div>')).toEqual([{ line: 2, property: "border-radius", clients: "Outlook" }]);
  });
  it("flags video and inline SVG, but not an SVG image", () => {
    const found = lintEmailHtml('<video src="a.mp4"></video>\n<svg></svg>\n<img src="logo.svg">');
    expect(found.map((w) => [w.line, w.property])).toEqual([[1, "video"], [2, "inline SVG"]]);
  });
  it("is quiet on plain html", () => {
    expect(lintEmailHtml('<p style="color:#000">a</p>')).toEqual([]);
  });
});
