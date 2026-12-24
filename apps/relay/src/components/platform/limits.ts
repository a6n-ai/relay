import { errorText } from "../lib/error-text";

export type Limits = { region: string; quota: number; dailyQuota: number; inviteCap: number };

const LABELS: Record<keyof Limits, string> = { region: "region", quota: "monthly quota", dailyQuota: "daily limit", inviteCap: "invites per day" };

export const changedLimits = (before: Limits, after: Limits): (keyof Limits)[] =>
  (Object.keys(LABELS) as (keyof Limits)[]).filter((key) => before[key] !== after[key]);

// One save per limit, so a failure does not stop the rest. Returns "label: reason" for each that failed.
export async function saveLimits(keys: (keyof Limits)[], save: (key: keyof Limits) => Promise<unknown>): Promise<string[]> {
  const failed: string[] = [];
  for (const key of keys) {
    try {
      await save(key);
    } catch (err) {
      failed.push(`${LABELS[key]}: ${errorText(err)}`);
    }
  }
  return failed;
}

// Number("") is 0, which would silently make the workspace unlimited.
export function wholeNumber(value: string, min: number, max = Number.MAX_SAFE_INTEGER): number | null {
  const n = Number(value);
  return value.trim() !== "" && Number.isInteger(n) && n >= min && n <= max ? n : null;
}
