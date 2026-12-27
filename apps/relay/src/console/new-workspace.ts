import type { Env } from "../env";
import { RelayError } from "../shared/errors";
import { describeError } from "../core/log";
import { inviteMember } from "../services/members";
import type { Session } from "../services/principal";
import { createWorkspace } from "../services/workspaces";
import { memberActor } from "./actor";

// The creator is always an owner. Naming someone else invites them as an owner too, and a refused invite never undoes the workspace.
export async function startWorkspace(env: Env, session: Session, input: { name: string; slug: string; ownerEmail?: string }): Promise<{ id: string; inviteFailed?: true }> {
  const { ownerEmail, ...details } = input;
  const { id } = await createWorkspace(env, session, details);
  if (!ownerEmail) return { id };
  try {
    await inviteMember(env, await memberActor(env, session, id, { write: true }), session.headers, { email: ownerEmail, role: "owner" });
    return { id };
  } catch (err) {
    console.error("first member not invited", id, err instanceof RelayError ? err.message : describeError(err));
    return { id, inviteFailed: true };
  }
}
