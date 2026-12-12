import { describe, expect, it } from "vitest";
import { attachProblem } from "../src/components/editor/attach";

const f = (name: string, size: number) => ({ name, size });

describe("attachProblem", () => {
  it("accepts up to three files of 5 MB or less", () => {
    expect(attachProblem([], [f("a.pdf", 1000), f("b.pdf", 5 * 1024 * 1024)])).toBeNull();
    expect(attachProblem([f("a", 1), f("b", 1)], [f("c", 1)])).toBeNull();
  });

  it("names the file that is too large", () => {
    expect(attachProblem([], [f("big.zip", 5 * 1024 * 1024 + 1)])).toBe("big.zip is over 5 MB.");
  });

  it("refuses a fourth file", () => {
    expect(attachProblem([f("a", 1), f("b", 1), f("c", 1)], [f("d", 1)])).toBe("Attach up to 3 files.");
  });

  it("refuses a file that is already attached", () => {
    expect(attachProblem([f("a.pdf", 1)], [f("a.pdf", 1)])).toBe("a.pdf is already attached.");
  });
});
