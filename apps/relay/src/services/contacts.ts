import { decodeCursor } from "../core/cursor";
import { addressIds } from "../core/limits";
import { clientFor } from "../do/client";
import type { ContactInput, ContactQuery } from "../do/contacts";
import type { Env } from "../env";
import { RelayError } from "../shared/errors";
import { allows, DELETE_CONTACT } from "../shared/permissions";
import type { ContactPageView, ContactView, SegmentView } from "../shared/views";
import { messageAccess } from "./inbox";
import { visibleNumbers } from "./whatsapp-inbox";
import { audit, type Principal } from "./principal";

// Contacts belong to the workspace, not to one app, so a key that belongs to an app never reaches them.
const wholeWorkspace = (p: Principal): void => {
  if (p.appId !== null) throw new RelayError("not found");
};

export async function listContacts(
  env: Env,
  p: Principal,
  q: ContactQuery,
): Promise<{ rows: ContactView[]; nextCursor: string | null; labels: { sections: string[]; tags: string[] }; segments: Pick<SegmentView, "id" | "name" | "appId">[] }> {
  wholeWorkspace(p);
  if (q.cursor !== undefined && !decodeCursor(q.cursor)) throw new RelayError("invalid cursor");
  return clientFor(env, p.workspaceId).listContacts(p.workspaceId, q);
}

export async function getContact(env: Env, p: Principal, id: string): Promise<ContactPageView> {
  wholeWorkspace(p);
  const stub = clientFor(env, p.workspaceId);
  const may = (resource: "mailbox" | "whatsapp") => allows(p.grants ?? [], { [resource]: ["read"] });
  const [contact, access, numbers] = await Promise.all([
    stub.getContact(p.workspaceId, id),
    may("mailbox") ? messageAccess(env, p) : { out: false, inbound: [] },
    may("whatsapp") ? visibleNumbers(env, p) : [],
  ]);
  if (!contact) throw new RelayError("not found");
  const { mail, chats } = await stub.contactHistory(p.workspaceId, contact, access, numbers.map((n) => n.id));
  const phoneOf = new Map(numbers.map((n) => [n.id, n.phone]));
  return { ...contact, mail, chats: chats.map((c) => ({ ...c, phone: phoneOf.get(c.numberId) ?? "" })) };
}

// The audit row names the contact by id. An address or phone number never reaches it.
export async function createContact(env: Env, p: Principal, input: ContactInput): Promise<{ id: string }> {
  wholeWorkspace(p);
  const id = await clientFor(env, p.workspaceId).createContact(p.workspaceId, input);
  await audit(env, p, "contact.create", id);
  return { id };
}

export async function updateContactDetails(env: Env, p: Principal, id: string, input: ContactInput): Promise<void> {
  wholeWorkspace(p);
  await clientFor(env, p.workspaceId).updateContact(p.workspaceId, id, input);
  await audit(env, p, "contact.update", id);
}

export async function deleteContact(env: Env, p: Principal, id: string): Promise<void> {
  wholeWorkspace(p);
  if (!allows(p.grants ?? [], DELETE_CONTACT)) throw new RelayError("forbidden");
  const personal = await addressIds(env, p.workspaceId, "personal");
  if (!(await clientFor(env, p.workspaceId).deleteContact(p.workspaceId, id, personal))) throw new RelayError("not found");
  await audit(env, p, "contact.delete", id);
}
