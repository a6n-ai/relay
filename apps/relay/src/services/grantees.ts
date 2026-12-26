import { and, eq } from "drizzle-orm";
import { securityDb } from "../db/security/client";
import { member, team, teamMember } from "../db/security/schema";
import type { Env } from "../env";
import type { Principal } from "./principal";

// Who a mailbox or WhatsApp number can be shared with to reach this user: their member row and their teams in this workspace.
export async function granteesOf(env: Env, p: Principal): Promise<{ memberId: string | null; teamIds: string[] }> {
  if (!p.userId) return { memberId: null, teamIds: [] };
  const db = securityDb(env);
  const [self] = await db
    .select({ id: member.id })
    .from(member)
    .where(and(eq(member.organizationId, p.workspaceId), eq(member.userId, p.userId)));
  const teams = await db
    .select({ id: teamMember.teamId })
    .from(teamMember)
    .innerJoin(team, eq(team.id, teamMember.teamId))
    .where(and(eq(teamMember.userId, p.userId), eq(team.organizationId, p.workspaceId)));
  return { memberId: self?.id ?? null, teamIds: teams.map((t) => t.id) };
}
