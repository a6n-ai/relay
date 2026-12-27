import { describe, expect, it } from "vitest";
import { healthVerdict, holdReason, nextNotice, worstRates } from "../core/reputation";

const DAY = 86_400_000;
const of = (sent: number, bounced: number, complained: number) => [{ sent, bounced, complained }];

describe("healthVerdict", () => {
  it("never acts below the minimum sample", () => {
    expect(healthVerdict(of(199, 199, 199))).toEqual({ level: "ok", reason: null });
    expect(worstRates(of(199, 199, 199))).toBeNull();
  });

  it("holds above 0.08% complaints first, then above 4% bounces", () => {
    expect(healthVerdict(of(10_000, 0, 9))).toEqual({ level: "hold", reason: "complaint_rate_high" });
    expect(healthVerdict(of(1000, 41, 0))).toEqual({ level: "hold", reason: "bounce_rate_high" });
    expect(holdReason(of(1000, 41, 2))).toBe("complaint_rate_high");
  });

  it("only warns on a single spam report, however small the send, and holds on the second", () => {
    expect(healthVerdict(of(200, 0, 1))).toEqual({ level: "warning", reason: "complaint_rate_high" });
    expect(healthVerdict(of(200, 0, 2))).toEqual({ level: "hold", reason: "complaint_rate_high" });
    expect(healthVerdict(of(200, 9, 1))).toEqual({ level: "hold", reason: "bounce_rate_high" });
  });

  it("warns above 0.05% complaints or 2% bounces, up to and including the hold limit", () => {
    expect(healthVerdict(of(10_000, 0, 6))).toEqual({ level: "warning", reason: "complaint_rate_high" });
    expect(healthVerdict(of(10_000, 0, 8))).toEqual({ level: "warning", reason: "complaint_rate_high" });
    expect(healthVerdict(of(1000, 21, 0))).toEqual({ level: "warning", reason: "bounce_rate_high" });
    expect(healthVerdict(of(1000, 40, 0))).toEqual({ level: "warning", reason: "bounce_rate_high" });
  });

  it("is ok at exactly the warning limit", () => {
    expect(healthVerdict(of(10_000, 200, 5))).toEqual({ level: "ok", reason: null });
  });

  it("lets a hold in one total win over a warning in another, and reports the worst rates", () => {
    const totals = [...of(1000, 25, 0), ...of(10_000, 0, 9)];
    expect(healthVerdict(totals)).toEqual({ level: "hold", reason: "complaint_rate_high" });
    expect(worstRates(totals)).toEqual({ bounce: 0.025, complaint: 0.0009 });
  });
});

describe("nextNotice", () => {
  it("alerts each time the level gets worse, and only then", () => {
    expect(nextNotice(undefined, "ok", DAY)).toEqual({ notice: null, alert: false });
    expect(nextNotice(undefined, "warning", DAY)).toEqual({ notice: { level: "warning", at: DAY }, alert: true });
    expect(nextNotice({ level: "warning", at: DAY }, "warning", 9 * DAY)).toEqual({ notice: null, alert: false });
    expect(nextNotice({ level: "warning", at: DAY }, "hold", DAY + 1)).toEqual({ notice: { level: "hold", at: DAY + 1 }, alert: true });
  });

  it("forgets a level only after a day, so a rate hovering at the limit alerts once", () => {
    expect(nextNotice({ level: "warning", at: DAY }, "ok", DAY + 1)).toEqual({ notice: null, alert: false });
    expect(nextNotice({ level: "warning", at: DAY }, "ok", 2 * DAY)).toEqual({ notice: { level: "ok", at: 2 * DAY }, alert: false });
  });
});
