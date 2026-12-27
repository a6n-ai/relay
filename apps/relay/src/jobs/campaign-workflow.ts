import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import { NonRetryableError } from "cloudflare:workflows";
import type { Env } from "../env";
import { CHUNK_SIZE, MAX_RUN_RECIPIENTS, type CampaignRunParams } from "../core/campaign-run";
import { AUDIENCE_FAILED, fetchAudiencePage } from "../core/audience-hook";
import { type AudiencePage } from "../core/audience-protocol";
import { clientFor } from "../do/client";
import { whatsappDailyLimit } from "../services/whatsapp-campaigns";
import { codeOf } from "../shared/errors";

export type CampaignStep = Pick<WorkflowStep, "do" | "sleep" | "sleepUntil">;

// Workflows allow 1,024 steps on Free and 10,000 on Paid (sleeps do not count). 1 start + 400 chunks fits both.
const MAX_CHUNKS = MAX_RUN_RECIPIENTS / CHUNK_SIZE;
// A hook page is three steps (page, ingest, pace), so 300 pages plus the start step stays under the Free limit of 1,024.
const HOOK_MAX_PAGES = 300;
const STEP_RETRY = { retries: { limit: 5, delay: "30 seconds", backoff: "exponential" }, timeout: "5 minutes" } as const;

const pick = ({ state, enqueued, paceMs }: { state: "done" | "stopped" | "more"; enqueued: number; paceMs: number }) => ({ state, enqueued, paceMs });

type Stub = ReturnType<typeof clientFor>;
type HookPageResult = { kind: "stale" } | { kind: "page"; page: AudiencePage };

// A hook page's step output is the whole page, which must stay under the 1 MiB per-step limit; the DO's 1,000,000-byte response cap keeps it there.
async function fetchHookPage(env: Env, stub: Stub, p: CampaignRunParams): Promise<HookPageResult> {
  const call = await stub.audienceCall(p.workspaceId, p.campaignId, p.runSeq);
  if (call === "stale") return { kind: "stale" };
  if (call === "no_hook") throw new NonRetryableError(AUDIENCE_FAILED);
  return { kind: "page", page: await fetchAudiencePage(env, call) };
}

export async function runCampaign(env: Env, p: CampaignRunParams, step: CampaignStep): Promise<"done" | "stopped"> {
  const stub = clientFor(env, p.workspaceId);
  try {
    if (p.at > Date.now()) await step.sleepUntil("wait", new Date(p.at));
    const started = await step.do("start", STEP_RETRY, async () => {
      const r = await stub.startCampaign(p.workspaceId, p.campaignId, p.runSeq);
      return typeof r === "object" ? { page: r.page } : r;
    });
    if (started === "stale") return "stopped";
    if (typeof started === "object") {
      for (let n = started.page; n < HOOK_MAX_PAGES; n++) {
        const got = await step.do(`page-${n}`, STEP_RETRY, () => fetchHookPage(env, stub, p));
        if (got.kind === "stale") return "stopped";
        const r = await step.do(`ingest-${n}`, STEP_RETRY, () =>
          stub.campaignHookPage(p.workspaceId, p.campaignId, p.runSeq, n, got.page).then(pick),
        );
        if (r.state === "done") return "done";
        if (r.state === "stopped") return "stopped";
        if (r.paceMs > 0) await step.sleep(`pace-${n}`, r.paceMs);
      }
    } else {
      for (let n = 0; n < MAX_CHUNKS; n++) {
        const r = await step.do(`chunk-${n}`, STEP_RETRY, () =>
          stub.campaignChunk(p.workspaceId, p.campaignId, p.runSeq).then(pick),
        );
        if (r.state === "done") return "done";
        if (r.state === "stopped") return "stopped";
        if (r.paceMs > 0) await step.sleep(`pace-${n}`, r.paceMs);
      }
    }
    await step.do("too-many", STEP_RETRY, () => stub.pauseRunning(p.workspaceId, p.campaignId, p.runSeq, "too_many_recipients"));
    return "stopped";
  } catch (err) {
    // A step that exhausted its retries would leave the campaign sending forever; pause it so the operator sees why.
    const reason = codeOf(err) === "audience_failed" ? "audience_failed" : "run_failed";
    await step.do("fail", STEP_RETRY, () => stub.pauseRunning(p.workspaceId, p.campaignId, p.runSeq, reason));
    return "stopped";
  }
}

// One start step, then two steps' worth of room for the failure path under the Free limit of 1,024.
const WHATSAPP_MAX_STEPS = 1_000;
// Meta frees its daily limit little by little, as each message turns 24 hours old.
const LIMIT_WAIT_MS = 60 * 60 * 1000;

export async function runWhatsAppCampaign(env: Env, p: CampaignRunParams, step: CampaignStep): Promise<"done" | "stopped"> {
  const stub = clientFor(env, p.workspaceId);
  try {
    if (p.at > Date.now()) await step.sleepUntil("wait", new Date(p.at));
    const numberId = await step.do("start", STEP_RETRY, () => stub.startWhatsAppCampaign(p.workspaceId, p.campaignId, p.runSeq));
    if (numberId === null) return "stopped";
    for (let n = 0; n < WHATSAPP_MAX_STEPS; n++) {
      const r = await step.do(`people-${n}`, STEP_RETRY, async () => {
        const limit = await whatsappDailyLimit(env, p.workspaceId, numberId);
        const { state, paceMs } = await stub.whatsappCampaignStep(p.workspaceId, p.campaignId, p.runSeq, limit);
        return { state, paceMs };
      });
      if (r.state === "done" || r.state === "stopped") return r.state;
      await step.sleep(`pace-${n}`, r.state === "limit" ? LIMIT_WAIT_MS : r.paceMs);
    }
    // Still not finished: a new run carries on from the same place.
    await step.do("too-long", STEP_RETRY, () => stub.pauseWhatsAppRun(p.workspaceId, p.campaignId, p.runSeq, "run_failed"));
    return "stopped";
  } catch {
    await step.do("fail", STEP_RETRY, () => stub.pauseWhatsAppRun(p.workspaceId, p.campaignId, p.runSeq, "run_failed"));
    return "stopped";
  }
}

export class CampaignWorkflow extends WorkflowEntrypoint<Env, CampaignRunParams> {
  async run(event: Readonly<WorkflowEvent<CampaignRunParams>>, step: WorkflowStep): Promise<"done" | "stopped"> {
    return event.payload.channel === "whatsapp" ? runWhatsAppCampaign(this.env, event.payload, step) : runCampaign(this.env, event.payload, step);
  }
}
