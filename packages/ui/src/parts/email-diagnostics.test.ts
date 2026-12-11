import { describe, expect, it } from "vitest";
import { emailDiagnostics } from "./email-diagnostics";

describe("emailDiagnostics", () => {
  it("flags a merge field nobody provides", () => {
    const [d] = emailDiagnostics("Hi {{nope}}", ["contact.name"]);
    expect(d).toMatchObject({ from: 3, to: 11, severity: "error" });
    expect(d!.message).toContain("nope");
  });
  it("accepts a known field, with or without a fallback", () => {
    expect(emailDiagnostics("Hi {{contact.name|there}} {{contact.name}}", ["contact.name"])).toEqual([]);
  });
  it("warns about css some clients drop, on its own line", () => {
    const [d] = emailDiagnostics('<p>a</p>\n<div style="border-radius:4px">b</div>', []);
    expect(d).toMatchObject({ from: 9, severity: "warning" });
    expect(d!.message).toContain("Outlook");
  });
});
