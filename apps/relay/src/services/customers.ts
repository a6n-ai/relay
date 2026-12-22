import { clientFor } from "../do/client";
import type { Env } from "../env";
import { RelayError } from "../shared/errors";
import { allows } from "../shared/permissions";
import type { CustomerEntryView, CustomerRowView } from "../shared/views";
import type { z } from "zod";
import { messageAccess } from "./inbox";
import { audit, type Principal } from "./principal";
import type { customerLabelsInput } from "./schemas";

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}$/;

// A customer's conversation spans every mailbox, so only a reader of all mail sees it; personal mailboxes stay out unless the workspace lets admins read them.
async function customerAccess(env: Env, p: Principal): Promise<{ allowed: boolean; except: string[] }> {
  if (!allows(p.grants ?? [], { mailbox: ["read"] })) throw new RelayError("forbidden");
  const access = await messageAccess(env, p);
  return { allowed: access.out && access.inbound === "all", except: access.exceptInbound ?? [] };
}

export async function listCustomers(
  env: Env,
  p: Principal,
  q: { q?: string; cursor?: string; section?: string; tag?: string },
): Promise<{ rows: CustomerRowView[]; nextCursor: string | null; labels: { sections: string[]; tags: string[] }; restricted: boolean; loadedAt: number }> {
  const { allowed, except } = await customerAccess(env, p);
  if (!allowed) return { rows: [], nextCursor: null, labels: { sections: [], tags: [] }, restricted: true, loadedAt: Date.now() };
  if (q.cursor !== undefined && !/^\d{1,7}$/.test(q.cursor)) throw new RelayError("invalid cursor");
  const page = await clientFor(env, p.workspaceId).listCustomers(p.workspaceId, q, except);
  return { ...page, restricted: false, loadedAt: Date.now() };
}

export async function getCustomer(env: Env, p: Principal, email: string): Promise<{ email: string; name: string | null; section: string | null; tags: string[]; entries: CustomerEntryView[] }> {
  const { allowed, except } = await customerAccess(env, p);
  const address = email.trim().toLowerCase();
  if (!allowed || !EMAIL.test(address)) throw new RelayError("not found");
  const { entries, name, section, tags } = await clientFor(env, p.workspaceId).customerTimeline(p.workspaceId, address, except);
  if (entries.length === 0) throw new RelayError("not found");
  return { email: address, name, section, tags, entries };
}

// Whoever can reply to customers can file them. The customer must already exist, so labels never name an address we have no mail with.
export async function setCustomerLabels(env: Env, p: Principal, email: string, input: z.infer<typeof customerLabelsInput>): Promise<{ section: string | null; tags: string[] }> {
  if (!allows(p.grants ?? [], { mailbox: ["send"] })) throw new RelayError("forbidden");
  await getCustomer(env, p, email);
  const address = email.trim().toLowerCase();
  const saved = await clientFor(env, p.workspaceId).setCustomerLabels(p.workspaceId, address, input);
  await audit(env, p, "customer.labels", address);
  return saved;
}
