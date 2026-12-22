// SES reviews an account at about 5% bounces or 0.1% complaints, and one workspace's list can put every client at risk,
// so a campaign pauses itself before it gets there. Below the sample size a single event swings the rate too much to act on.
export const HEALTH_MIN_SAMPLE = 200;
export const BOUNCE_RATE_LIMIT = 0.05;
export const COMPLAINT_RATE_LIMIT = 0.001;

export type PauseReason = "complaint_rate_high" | "bounce_rate_high";

export function unhealthyReason(c: { sent: number; bounced: number; complained: number }): PauseReason | null {
  if (c.sent < HEALTH_MIN_SAMPLE) return null;
  if (c.complained / c.sent > COMPLAINT_RATE_LIMIT) return "complaint_rate_high";
  if (c.bounced / c.sent > BOUNCE_RATE_LIMIT) return "bounce_rate_high";
  return null;
}

// Recent campaigns are summed across the workspace, so splitting a list over several campaigns does not dodge the limit.
export const HEALTH_WINDOW_MS = 7 * 86_400_000;
// A super admin can clear a hold for this long after checking the list; the limits then apply again.
export const HEALTH_OVERRIDE_MS = 24 * 3_600_000;
export const HEALTH_OVERRIDE_KEY = "health:override";
