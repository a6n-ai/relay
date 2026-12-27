import { eq } from "drizzle-orm";
import { pickMailer } from "../auth/mailers";
import { parseRoles } from "../auth/session";
import { describeError } from "../core/log";
import type { HealthAlert, HealthRates, PauseReason } from "../core/reputation";
import { securityDb } from "../db/security/client";
import { member, user, workspace } from "../db/security/schema";
import { clientFor } from "../do/client";
import type { Env } from "../env";
import { RelayError } from "../shared/errors";
import { audit, type Principal } from "./principal";

export async function sendingHealth(env: Env, p: Principal) {
  const { level, reason, rates, overrideUntil, reviewAt } = await clientFor(env, p.workspaceId).healthSummary(p.workspaceId);
  return { level, reason, rates, overrideUntil, reviewAt };
}
export type SendingHealth = Awaited<ReturnType<typeof sendingHealth>>;

const percent = (n: number) => `${(n * 100).toFixed(2)}%`;
const PROBLEM: Record<PauseReason, (rates: HealthRates) => string> = {
  complaint_rate_high: (r) => `${percent(r.complaint)} of recent mail was marked as spam`,
  bounce_rate_high: (r) => `${percent(r.bounce)} of recent mail bounced`,
};
const FIX: Record<PauseReason, string> = {
  complaint_rate_high: "Send only to people who asked for your mail, leave out anyone who has not opened it in months, and keep the unsubscribe link easy to find.",
  bounce_rate_high: "Remove old, bought or guessed addresses from your segments before you send again.",
};

async function workspaceName(env: Env, workspaceId: string): Promise<string> {
  const [row] = await securityDb(env).select({ name: workspace.name }).from(workspace).where(eq(workspace.id, workspaceId));
  return row?.name ?? workspaceId;
}

async function ownersAndAdmins(env: Env, workspaceId: string): Promise<string[]> {
  const rows = await securityDb(env)
    .select({ email: user.email, role: member.role })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(eq(member.organizationId, workspaceId));
  return rows.filter((r) => parseRoles(r.role).some((role) => role === "owner" || role === "admin")).map((r) => r.email);
}

// Tells the workspace's owners and admins, and the platform owner. Never throws: the delivery events behind it are already saved.
export async function announceHealth(env: Env, workspaceId: string, { level, reason, rates }: HealthAlert): Promise<void> {
  try {
    const [name, people] = await Promise.all([workspaceName(env, workspaceId), ownersAndAdmins(env, workspaceId)]);
    const held = level === "hold";
    const body = [
      `${PROBLEM[reason](rates)} in the workspace ${name}.`,
      held ? "Campaigns and other marketing mail are on hold. Sign-in codes, receipts and other one-to-one mail still go out." : "Mail still goes out. If this gets worse, Relay puts campaigns on hold.",
      FIX[reason],
      `${held ? "When your segments are clean, ask for a review on Overview" : "See your rates on Overview"}: ${env.BETTER_AUTH_URL}`,
    ].join("\n\n");
    const mailer = pickMailer(env.OTP_MAILER, env);
    const to = [...new Set([...people, ...(env.ACCESS_NOTIFY_EMAIL ? [env.ACCESS_NOTIFY_EMAIL] : [])])];
    const results = await Promise.allSettled(to.map((email) => mailer.send(email, body, held ? "health-hold" : "health-warning")));
    const failed = results.filter((r) => r.status === "rejected").length;
    if (failed > 0) console.error(`sending health notice: ${failed} of ${to.length} failed`, workspaceId);
    if (failed > 0 && failed === to.length) await clientFor(env, workspaceId).releaseHealthAlert(workspaceId);
  } catch (err) {
    console.error("sending health notice failed", workspaceId, describeError(err));
    await clientFor(env, workspaceId).releaseHealthAlert(workspaceId).catch(() => {});
  }
}

export async function requestHealthReview(env: Env, p: Principal): Promise<void> {
  const answer = await clientFor(env, p.workspaceId).requestHealthReview(p.workspaceId);
  if (answer === "not_held") throw new RelayError("not_on_hold");
  if (answer === "already") return;
  await audit(env, p, "workspace.health_review", p.workspaceId);
  if (!env.ACCESS_NOTIFY_EMAIL) return;
  const name = await workspaceName(env, p.workspaceId);
  // The request also shows in Admin, so a failed mail does not lose it.
  await pickMailer(env.OTP_MAILER, env)
    .send(env.ACCESS_NOTIFY_EMAIL, `The workspace ${name} asked for its sending hold to be reviewed.\n\nCheck its segments, then lift the hold in Admin: ${env.BETTER_AUTH_URL}/admin`, "health-review")
    .catch(() => console.error("health review notice failed", p.workspaceId));
}
