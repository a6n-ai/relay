import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { WhatsAppTemplatesJob } from "../core/jobs";
import { createTemplate, deleteTemplate, listTemplates, metaComponents, uploadSample } from "../core/whatsapp/templates";
import { coreDb } from "../db/core/client";
import { whatsappAccount } from "../db/core/schema";
import { clientFor } from "../do/client";
import type { Env } from "../env";
import { META_REFUSED_LEAD, RelayError } from "../shared/errors";
import { allows } from "../shared/permissions";
import { whatsappFileRule } from "../shared/whatsapp";
import { TEMPLATE_LIMITS, templateProblem } from "../shared/whatsapp-template";
import { audit, type Principal } from "./principal";
import { visibleNumbers } from "./whatsapp-inbox";
import { openAccountToken } from "./whatsapp-numbers";

const text = (max: number) => z.string().trim().min(1).max(max);
const button = { text: text(TEMPLATE_LIMITS.button) };
const common = { accountId: z.string().min(1).max(64), name: z.string().regex(/^[a-z0-9_]{1,512}$/), language: z.string().regex(/^[a-z]{2,3}(_[A-Z]{2})?$/) };

export const templateCreateSchema = z
  .discriminatedUnion("category", [
    z.object({
      ...common,
      category: z.enum(["UTILITY", "MARKETING"]),
      header: z
        .discriminatedUnion("kind", [
          z.object({ kind: z.literal("text"), text: text(TEMPLATE_LIMITS.header), sample: text(TEMPLATE_LIMITS.header).optional() }),
          z.object({ kind: z.enum(["image", "video", "document"]), handle: text(4000) }),
        ])
        .nullable(),
      body: text(TEMPLATE_LIMITS.body),
      samples: z.array(text(TEMPLATE_LIMITS.body)).max(50),
      footer: text(TEMPLATE_LIMITS.footer).optional(),
      buttons: z
        .array(
          z.discriminatedUnion("type", [
            z.object({ ...button, type: z.literal("QUICK_REPLY") }),
            z.object({ ...button, type: z.literal("URL"), url: text(TEMPLATE_LIMITS.url), sample: text(TEMPLATE_LIMITS.url).optional() }),
            z.object({ ...button, type: z.literal("PHONE_NUMBER"), phone: z.string().regex(/^\+[1-9]\d{6,14}$/) }),
          ]),
        )
        .max(TEMPLATE_LIMITS.buttons),
    }),
    z.object({
      ...common,
      category: z.literal("AUTHENTICATION"),
      securityLine: z.boolean(),
      expiresInMinutes: z.number().int().min(1).max(90).optional(),
      oneTap: z.object({ packageName: z.string().regex(/^[A-Za-z]\w*(\.[A-Za-z]\w*)+$/).max(224), signatureHash: z.string().regex(/^[A-Za-z0-9+/=]{11}$/) }).optional(),
    }),
  ])
  .superRefine((t, ctx) => {
    const problem = t.category !== "AUTHENTICATION" ? templateProblem(t) : null;
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });
export type TemplateCreateInput = z.output<typeof templateCreateSchema>;

function requireManage(p: Principal): void {
  if (!allows(p.grants ?? [], { whatsapp: ["manage"] })) throw new RelayError("forbidden");
}

async function openAccount(env: Env, workspaceId: string, accountId: string): Promise<{ token: string; wabaId: string }> {
  const [row] = await coreDb(env)
    .select()
    .from(whatsappAccount)
    .where(and(eq(whatsappAccount.id, accountId), eq(whatsappAccount.workspaceId, workspaceId), eq(whatsappAccount.status, "connected")));
  if (!row) throw new RelayError("not found");
  return { token: await openAccountToken(env, row), wabaId: row.wabaId };
}

const refused = (reason: string | null) => new RelayError("whatsapp_template_refused", undefined, reason ? `${META_REFUSED_LEAD} ${reason}` : undefined);

// False: Meta did not give the list, so what Relay knows stays.
export async function syncWhatsAppTemplates(env: Env, wabaId: string, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const [row] = await coreDb(env).select().from(whatsappAccount).where(eq(whatsappAccount.wabaId, wabaId));
  if (!row || row.status !== "connected") return true;
  const startedAt = Date.now();
  const list = await listTemplates({ token: await openAccountToken(env, row), wabaId }, fetchImpl);
  if (!list) return false;
  await clientFor(env, row.workspaceId).replaceWhatsAppTemplates(row.workspaceId, row.id, list, startedAt);
  return true;
}

export async function queueTemplateSync(env: Env): Promise<void> {
  const rows = await coreDb(env).select({ wabaId: whatsappAccount.wabaId }).from(whatsappAccount).where(eq(whatsappAccount.status, "connected"));
  const jobs = rows.map(({ wabaId }) => ({ body: { kind: "templates", wabaId } satisfies WhatsAppTemplatesJob }));
  for (let i = 0; i < jobs.length; i += 100) await env.WHATSAPP_EVENTS.sendBatch(jobs.slice(i, i + 100));
}

// Members see the templates of the numbers they can open.
export async function listWhatsAppTemplates(env: Env, p: Principal, onlyAccountId?: string) {
  if (!allows(p.grants ?? [], { whatsapp: ["read"] })) throw new RelayError("forbidden");
  const phones = new Map<string, string[]>();
  for (const n of await visibleNumbers(env, p)) {
    if (!onlyAccountId || n.accountId === onlyAccountId) phones.set(n.accountId, [...(phones.get(n.accountId) ?? []), n.phone]);
  }
  const accounts = [...phones].map(([id, list]) => ({ id, phones: list }));
  const rows = accounts.length > 0 ? await clientFor(env, p.workspaceId).listWhatsAppTemplates(p.workspaceId, accounts.map((a) => a.id)) : [];
  const templates = rows.map((t) => ({
    id: t.id, accountId: t.accountId, name: t.name, language: t.language, category: t.category, status: t.status, reason: t.reason, components: t.components,
  }));
  return { accounts, templates };
}

export async function refreshWhatsAppTemplates(env: Env, p: Principal, fetchImpl: typeof fetch = fetch): Promise<void> {
  requireManage(p);
  const rows = await coreDb(env)
    .select({ wabaId: whatsappAccount.wabaId })
    .from(whatsappAccount)
    .where(and(eq(whatsappAccount.workspaceId, p.workspaceId), eq(whatsappAccount.status, "connected")));
  const done = await Promise.all(rows.map((r) => syncWhatsAppTemplates(env, r.wabaId, fetchImpl)));
  if (done.includes(false)) throw new RelayError("whatsapp_templates_unavailable");
}

export async function createWhatsAppTemplate(env: Env, p: Principal, input: TemplateCreateInput, fetchImpl: typeof fetch = fetch): Promise<{ id: string }> {
  requireManage(p);
  const { accountId, name, language } = input;
  const made = await createTemplate(await openAccount(env, p.workspaceId, accountId), input, fetchImpl);
  if (made.kind === "refused") throw refused(made.reason);
  const { id, status, category } = made;
  await clientFor(env, p.workspaceId).saveWhatsAppTemplate(p.workspaceId, accountId, {
    id, name, language, category, status, reason: null, components: JSON.stringify(metaComponents(input)),
  });
  await audit(env, p, "whatsapp_template.create", id, { name, language, category });
  return { id };
}

export async function deleteWhatsAppTemplate(env: Env, p: Principal, input: { accountId: string; id: string }, fetchImpl: typeof fetch = fetch): Promise<void> {
  requireManage(p);
  const account = await openAccount(env, p.workspaceId, input.accountId);
  const stub = clientFor(env, p.workspaceId);
  const found = (await stub.listWhatsAppTemplates(p.workspaceId, [input.accountId])).find((t) => t.id === input.id);
  if (!found) throw new RelayError("not found");
  const { id, name, language } = found;
  const gone = await deleteTemplate(account, { id, name }, fetchImpl);
  if (!gone.ok) throw refused(gone.reason);
  await stub.dropWhatsAppTemplate(p.workspaceId, id);
  await audit(env, p, "whatsapp_template.delete", id, { name, language });
}

const SAMPLE_TYPES = new Set(["image/jpeg", "image/png", "video/mp4", "application/pdf"]);

export async function uploadTemplateSample(env: Env, p: Principal, accountId: string, request: Request, fetchImpl: typeof fetch = fetch) {
  requireManage(p);
  const contentType = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  const size = Number(request.headers.get("content-length"));
  const rule = whatsappFileRule(contentType);
  if (!rule || !SAMPLE_TYPES.has(contentType)) throw new RelayError("whatsapp_file_type");
  if (!request.body || !Number.isSafeInteger(size) || size <= 0) throw new RelayError("invalid input");
  if (size > rule.max) throw new RelayError("whatsapp_file_too_large");
  const { token } = await openAccount(env, p.workspaceId, accountId);
  const handle = await uploadSample(token, { body: request.body, size, contentType }, fetchImpl);
  if (!handle) throw refused("the sample file could not be uploaded.");
  return { handle, kind: rule.kind };
}
