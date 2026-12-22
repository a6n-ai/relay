import { clientFor } from "../do/client";
import type { Env } from "../env";
import { RelayError } from "../shared/errors";
import { allows } from "../shared/permissions";
import type { CustomerEntryView, CustomerRowView } from "../shared/views";
import { messageAccess } from "./inbox";
import type { Principal } from "./principal";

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
  q: { q?: string; cursor?: string },
): Promise<{ rows: CustomerRowView[]; nextCursor: string | null; restricted: boolean; loadedAt: number }> {
  const { allowed, except } = await customerAccess(env, p);
  if (!allowed) return { rows: [], nextCursor: null, restricted: true, loadedAt: Date.now() };
  if (q.cursor !== undefined && !/^\d{1,7}$/.test(q.cursor)) throw new RelayError("invalid cursor");
  const page = await clientFor(env, p.workspaceId).listCustomers(p.workspaceId, q, except);
  return { ...page, restricted: false, loadedAt: Date.now() };
}

export async function getCustomer(env: Env, p: Principal, email: string): Promise<{ email: string; name: string | null; entries: CustomerEntryView[] }> {
  const { allowed, except } = await customerAccess(env, p);
  const address = email.trim().toLowerCase();
  if (!allowed || !EMAIL.test(address)) throw new RelayError("not found");
  const { entries, name } = await clientFor(env, p.workspaceId).customerTimeline(p.workspaceId, address, except);
  if (entries.length === 0) throw new RelayError("not found");
  return { email: address, name, entries };
}
