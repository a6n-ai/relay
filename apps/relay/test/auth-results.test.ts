import { describe, expect, it } from "vitest";
import { senderAuthenticated } from "../src/do/auth-results";

describe("senderAuthenticated", () => {
  it("accepts a DMARC pass bound to the From domain", () => {
    expect(senderAuthenticated("mx.cloudflare.net; dmarc=pass (p=none) header.from=example.com", "sam@example.com")).toBe(true);
    expect(senderAuthenticated("mx; dmarc=pass header.from=example.com", "sam@mail.example.com")).toBe(true);
  });

  it("accepts an aligned DKIM or SPF pass", () => {
    expect(senderAuthenticated("mx; dkim=pass header.d=example.com header.s=k1", "sam@example.com")).toBe(true);
    expect(senderAuthenticated("mx; dkim=pass header.d=example.com", "sam@mail.example.com")).toBe(true);
    expect(senderAuthenticated("mx; spf=pass smtp.mailfrom=bounce@example.com", "sam@example.com")).toBe(true);
    expect(senderAuthenticated('mx; spf=pass smtp.mailfrom="example.com"', "sam@example.com")).toBe(true);
  });

  it("refuses a pass for another domain, a failure, a missing verdict and a lookalike", () => {
    expect(senderAuthenticated("mx; dmarc=pass header.from=evil.net", "sam@example.com")).toBe(false);
    expect(senderAuthenticated("mx; dmarc=pass", "sam@example.com")).toBe(false);
    expect(senderAuthenticated("mx; dkim=pass header.d=evil.net", "sam@example.com")).toBe(false);
    expect(senderAuthenticated("mx; spf=pass smtp.mailfrom=evil.net", "sam@example.com")).toBe(false);
    expect(senderAuthenticated("mx; dkim=pass header.d=badexample.com", "sam@example.com")).toBe(false);
    expect(senderAuthenticated("mx; dkim=fail header.d=example.com", "sam@example.com")).toBe(false);
    expect(senderAuthenticated("mx; dmarc=none", "sam@example.com")).toBe(false);
    expect(senderAuthenticated("mx; dmarc=fail header.from=example.com; dkim=pass header.d=example.com", "sam@example.com")).toBe(false);
    expect(senderAuthenticated(null, "sam@example.com")).toBe(false);
    expect(senderAuthenticated("mx; dmarc=pass header.from=example.com", null)).toBe(false);
  });

  it("does not read a verdict out of a comment or a quoted string", () => {
    expect(senderAuthenticated("mx; dmarc=none (x; dmarc=pass header.from=example.com)", "sam@example.com")).toBe(false);
    expect(senderAuthenticated('mx; dmarc=none reason="a; dmarc=pass header.from=example.com"', "sam@example.com")).toBe(false);
    expect(senderAuthenticated("mx; x-dmarc=pass header.from=example.com", "sam@example.com")).toBe(false);
    expect(senderAuthenticated('mx; dmarc=none reason="a\\"; dmarc=pass header.from=example.com"', "sam@example.com")).toBe(false);
    expect(senderAuthenticated('mx; dmarc=none reason="open; dmarc=pass header.from=example.com', "sam@example.com")).toBe(false);
    expect(senderAuthenticated("mx; dmarc=none (a \\) b; dmarc=pass header.from=example.com)", "sam@example.com")).toBe(false);
  });
});
