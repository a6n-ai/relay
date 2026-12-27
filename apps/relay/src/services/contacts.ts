import { decodeCursor } from "../core/cursor";
import { clientFor } from "../do/client";
import type { ContactInput, ContactQuery } from "../do/contacts";
import type { Env } from "../env";
import { RelayError } from "../shared/errors";
import type { ContactDetailView, ContactView, ListView } from "../shared/views";
import { audit, type Principal } from "./principal";

// Contacts belong to the workspace, not to one app, so a key that belongs to an app never reaches them.
const wholeWorkspace = (p: Principal): void => {
  if (p.appId !== null) throw new RelayError("not found");
};

export async function listContacts(
  env: Env,
  p: Principal,
  q: ContactQuery,
): Promise<{ rows: ContactView[]; nextCursor: string | null; labels: { sections: string[]; tags: string[] }; lists: Pick<ListView, "id" | "name" | "appId">[] }> {
  wholeWorkspace(p);
  if (q.cursor !== undefined && !decodeCursor(q.cursor)) throw new RelayError("invalid cursor");
  return clientFor(env, p.workspaceId).listContacts(p.workspaceId, q);
}

export async function getContact(env: Env, p: Principal, id: string): Promise<ContactDetailView> {
  wholeWorkspace(p);
  const contact = await clientFor(env, p.workspaceId).getContact(p.workspaceId, id);
  if (!contact) throw new RelayError("not found");
  return contact;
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
