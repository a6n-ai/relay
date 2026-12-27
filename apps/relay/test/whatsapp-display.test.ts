import { describe, expect, it } from "vitest";
import { customerHandle, customerName, failureText, replyTimeLeft } from "../src/shared/whatsapp";

const MIN = 60_000;

describe("WhatsApp display text", () => {
  it("names a customer by profile, then phone, then username", () => {
    expect(customerName({ name: "Mei", phone: "+6591110000", username: "mei" })).toBe("Mei");
    expect(customerName({ name: null, phone: "+6591110000", username: "mei" })).toBe("+6591110000");
    expect(customerName({ name: null, phone: null, username: "mei" })).toBe("@mei");
    expect(customerName({ name: null, phone: null, username: null })).toBe("WhatsApp customer");
    expect(customerHandle({ name: "Mei", phone: null, username: null })).toBeNull();
  });

  it("explains a failure without Meta's own wording", () => {
    expect(failureText("Meta error 131026: Message undeliverable")).toBe("This person cannot get WhatsApp messages on that number.");
    expect(failureText("Meta error 1: Unknown")).toBe("WhatsApp did not accept this message.");
    expect(failureText(null)).toBe("WhatsApp did not accept this message.");
    expect(failureText("whatsapp_opted_out")).toContain("STOP");
  });

  it("says how long a reply is possible", () => {
    expect(replyTimeLeft(null, 0)).toBeNull();
    expect(replyTimeLeft(1000, 1000)).toBeNull();
    expect(replyTimeLeft(MIN / 2, 0)).toBe("1 min left to reply");
    expect(replyTimeLeft(59 * MIN, 0)).toBe("59 min left to reply");
    expect(replyTimeLeft(125 * MIN, 0)).toBe("2 h left to reply");
  });
});
