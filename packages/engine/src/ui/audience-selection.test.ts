import { describe, expect, it } from "vitest";
import { setLists, withSegment } from "./audience-selection";

describe("withSegment", () => {
  it("removes the segment when the last rule is cleared", () => {
    const typed = withSegment({ listIds: ["a"] }, { minOrderCount: 2 });
    expect(typed.segment).toEqual({ minOrderCount: 2 });
    expect(withSegment(typed, { minOrderCount: undefined })).toEqual({ listIds: ["a"], segment: undefined });
  });

  it("keeps the other rules", () => {
    const value = { segment: { minOrderCount: 2, minTotalSpend: 50 } };
    expect(withSegment(value, { minOrderCount: undefined }).segment).toEqual({ minTotalSpend: 50 });
  });
});

describe("setLists", () => {
  it("adds the given lists once and removes only them", () => {
    expect(setLists(["a"], ["a", "b"], true)).toEqual(["a", "b"]);
    expect(setLists(["a", "b", "c"], ["a", "b"], false)).toEqual(["c"]);
  });
});
