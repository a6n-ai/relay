import { describeError } from "../core/log";
import { measureStorage } from "../core/storage";
import { releaseStalePendingDomains } from "../services/domain-state";
import { pruneAiClients } from "../services/ai-clients";
import { pruneExpiredSessions } from "../services/embed-sessions";
import { queueTemplateSync } from "../services/whatsapp-templates";
import type { Env } from "../env";
import { pruneDeadLetters } from "./dead-letter-consumer";
import { sweepWorkspaces } from "./do-sweep";

// A release, prune or measurement failure is logged, never fatal to the sweep.
export async function sweepAll(env: Env) {
  const swept = await sweepWorkspaces(env);
  let releasedDomains = 0;
  try {
    releasedDomains = await releaseStalePendingDomains(env);
  } catch (err) {
    console.error("stale domain release failed", describeError(err));
  }
  try {
    await pruneExpiredSessions(env);
  } catch (err) {
    console.error("embed session prune failed", describeError(err));
  }
  try {
    await pruneAiClients(env);
  } catch (err) {
    console.error("AI client prune failed", describeError(err));
  }
  try {
    await pruneDeadLetters(env);
  } catch (err) {
    console.error("dead letter prune failed", describeError(err));
  }
  try {
    await queueTemplateSync(env);
  } catch (err) {
    console.error("WhatsApp template sync failed", describeError(err));
  }
  try {
    await measureStorage(env);
  } catch (err) {
    console.error("storage measurement failed", describeError(err));
  }
  return { ...swept, releasedDomains };
}
