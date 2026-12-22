import { describe, expect, it } from "vitest";
import { unhealthyReason } from "../core/reputation";

describe("unhealthyReason", () => {
  it("never acts below the minimum sample", () => {
    expect(unhealthyReason({ sent: 199, bounced: 199, complained: 199 })).toBeNull();
  });

  it("flags complaints above 0.1% first, then bounces above 5%", () => {
    expect(unhealthyReason({ sent: 1000, bounced: 0, complained: 2 })).toBe("complaint_rate_high");
    expect(unhealthyReason({ sent: 1000, bounced: 51, complained: 0 })).toBe("bounce_rate_high");
    expect(unhealthyReason({ sent: 1000, bounced: 51, complained: 2 })).toBe("complaint_rate_high");
  });

  it("allows exactly the limit", () => {
    expect(unhealthyReason({ sent: 1000, bounced: 50, complained: 1 })).toBeNull();
  });
});
