// SES reviews an account at about 5% bounces or 0.1% complaints, and one workspace's list can put every client at risk,
// so Relay warns a workspace first and holds its marketing mail before it gets there. Below the sample size a single event swings the rate too much to act on.
const HEALTH_MIN_SAMPLE = 200;
type Limit = HealthRates & { minComplaints: number };
// One spam report is a warning at most: on a small send it alone passes the hold rate.
const HOLD: Limit = { bounce: 0.04, complaint: 0.0008, minComplaints: 2 };
const WARN: Limit = { bounce: 0.02, complaint: 0.0005, minComplaints: 1 };

export type SendTotals = { sent: number; bounced: number; complained: number };
export type HealthRates = { bounce: number; complaint: number };
export type PauseReason = "complaint_rate_high" | "bounce_rate_high";
export type HealthLevel = "ok" | "warning" | "hold";

function overLimit(c: SendTotals, limit: Limit): PauseReason | null {
  if (c.sent < HEALTH_MIN_SAMPLE) return null;
  if (c.complained >= limit.minComplaints && c.complained / c.sent > limit.complaint) return "complaint_rate_high";
  if (c.bounced / c.sent > limit.bounce) return "bounce_rate_high";
  return null;
}

// Each total is judged alone, so healthy volume in one place never hides a bad rate in another.
const firstOver = (totals: SendTotals[], limit: Limit): PauseReason | null => totals.map((c) => overLimit(c, limit)).find((r) => r !== null) ?? null;

export const holdReason = (totals: SendTotals[]): PauseReason | null => firstOver(totals, HOLD);

export function healthVerdict(totals: SendTotals[]): { level: HealthLevel; reason: PauseReason | null } {
  const held = holdReason(totals);
  if (held) return { level: "hold", reason: held };
  const warned = firstOver(totals, WARN);
  return warned ? { level: "warning", reason: warned } : { level: "ok", reason: null };
}

// The highest rates among the totals that count, which are the ones the verdict used. Null while there is too little mail to judge.
export function worstRates(totals: SendTotals[]): HealthRates | null {
  const judged = totals.filter((c) => c.sent >= HEALTH_MIN_SAMPLE);
  if (judged.length === 0) return null;
  return { bounce: Math.max(...judged.map((c) => c.bounced / c.sent)), complaint: Math.max(...judged.map((c) => c.complained / c.sent)) };
}

export type HealthAlert = { level: Exclude<HealthLevel, "ok">; reason: PauseReason; rates: HealthRates };

// The level the workspace was last told about, and when.
export type HealthNotice = { level: HealthLevel; at: number };
export const HEALTH_NOTICE_KEY = "health:notice";
const RANK: Record<HealthLevel, number> = { ok: 0, warning: 1, hold: 2 };
// A better level is remembered only a day after the last notice, so a rate hovering at a limit does not mail people on every bounce.
const NOTICE_SETTLE_MS = 24 * 3_600_000;

// The notice to store (null keeps the last one), and whether people must hear about it.
export function nextNotice(last: HealthNotice | undefined, level: HealthLevel, now: number): { notice: HealthNotice | null; alert: boolean } {
  const change = RANK[level] - RANK[last?.level ?? "ok"];
  if (change > 0) return { notice: { level, at: now }, alert: true };
  if (change < 0 && last && now - last.at >= NOTICE_SETTLE_MS) return { notice: { level, at: now }, alert: false };
  return { notice: null, alert: false };
}

// Recent campaigns are summed across the workspace, so splitting a list over several campaigns does not dodge the limit.
export const HEALTH_WINDOW_MS = 7 * 86_400_000;
// A bounce or complaint is checked at once; other events at most this often, to notice a workspace that grows past the sample size.
export const HEALTH_CHECK_MS = 3_600_000;
export const HEALTH_CHECKED_KEY = "health:checked";
// A super admin can clear a hold for this long after checking the list; the limits then apply again.
export const HEALTH_OVERRIDE_MS = 24 * 3_600_000;
export const HEALTH_OVERRIDE_KEY = "health:override";
// When the workspace last asked for its hold to be reviewed. It can ask again after a day.
export const HEALTH_REVIEW_MS = 24 * 3_600_000;
export const HEALTH_REVIEW_KEY = "health:review";
