import { describe, expect, it } from "vitest";
import { errorText } from "../src/components/lib/error-text";

describe("errorText", () => {
  it("maps a known server message to plain copy, not the raw message", () => {
    const text = errorText(new Error("forbidden"));
    expect(text).not.toBe("forbidden");
    expect(text).not.toBe(errorText(new Error("no such message")));
  });

  it("shows the refusals that name campaigns or addresses as sent", () => {
    const sender = 'Still the sender of campaigns "Spring". Change their sender, then move the address.';
    const addresses = "Move or delete these addresses first: hi@acme.com, ops@acme.com.";
    expect(errorText(new Error(sender))).toBe(sender);
    expect(errorText(new Error(addresses))).toBe(addresses);
  });

  it("falls back for an unknown message, a prototype key or a non-error, never the raw text", () => {
    const fallback = errorText(null);
    expect(errorText(new Error("forbidden-ish"))).toBe(fallback);
    expect(errorText(new Error("constructor"))).toBe(fallback);
    expect(errorText("forbidden")).toBe(fallback);
    expect(errorText(new Error("forbidden-ish"), "Could not save.")).toBe("Could not save.");
  });
});
