import { and, desc, eq, exists, lt, not } from "drizzle-orm";
import { writeAudit } from "../auth/audit";
import { securityDb } from "../db/security/client";
import { oauthAccessToken, oauthClient, oauthClientAssertion, oauthConsent, oauthRefreshToken, user } from "../db/security/schema";
import type { Env } from "../env";
import { AI_SCOPES, type AiScope } from "../shared/ai-scopes";
import { RelayError } from "../shared/errors";

export type AiClientView = { clientId: string; name: string; scopes: AiScope[]; connectedAt: number | null };
export type AiRequestView = { name: string; returnsTo: string; onThisComputer: boolean; person: string; scopes: AiScope[] };

const isScope = (s: string): s is AiScope => Object.hasOwn(AI_SCOPES, s);
export const parseList = (json: string): string[] => {
  const value: unknown = JSON.parse(json);
  return Array.isArray(value) ? value.map(String) : [];
};

// What the connect page shows. The name is the client's own claim, so the page also shows where the person is sent back to.
export async function aiRequest(env: Env, userId: string, q: { clientId: string; redirectUri: string; scope: string }): Promise<AiRequestView> {
  const db = securityDb(env);
  const [client] = await db.select().from(oauthClient).where(eq(oauthClient.clientId, q.clientId));
  const [me] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId));
  if (!client || client.disabled || !me || !URL.canParse(q.redirectUri)) throw new RelayError("not found");
  const back = new URL(q.redirectUri);
  return {
    name: client.name?.trim().slice(0, 80) || "An AI app",
    // Outside http, the host part is any text the app chose, so only the link type is shown.
    returnsTo: back.protocol === "https:" || back.protocol === "http:" ? back.host : `an app that opens ${back.protocol} links`,
    onThisComputer: ["127.0.0.1", "localhost", "[::1]"].includes(back.hostname),
    person: me.email,
    scopes: q.scope.split(" ").filter(isScope),
  };
}

export async function listAiClients(env: Env, userId: string): Promise<AiClientView[]> {
  const rows = await securityDb(env)
    .select({ clientId: oauthClient.clientId, name: oauthClient.name, scopes: oauthConsent.scopes, connectedAt: oauthConsent.createdAt })
    .from(oauthConsent)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(eq(oauthConsent.userId, userId))
    .orderBy(desc(oauthConsent.createdAt));
  return rows.map((r) => ({ clientId: r.clientId, name: r.name || "An AI app", scopes: parseList(r.scopes).filter(isScope), connectedAt: r.connectedAt?.getTime() ?? null }));
}

// The consent row is read on every AI request, so removing it stops the client at once, even with an unexpired token.
export async function disconnectAiClient(env: Env, userId: string, clientId: string): Promise<void> {
  const db = securityDb(env);
  const mine = <T extends typeof oauthConsent | typeof oauthRefreshToken | typeof oauthAccessToken>(t: T) => and(eq(t.userId, userId), eq(t.clientId, clientId));
  await db.batch([
    db.delete(oauthConsent).where(mine(oauthConsent)),
    db.delete(oauthAccessToken).where(mine(oauthAccessToken)),
    db.delete(oauthRefreshToken).where(mine(oauthRefreshToken)),
  ]);
  await writeAudit(env, { action: "ai_client.disconnect", actorUserId: userId, target: clientId });
}

const ABANDONED_MS = 7 * 24 * 60 * 60 * 1000;

// Any AI app may register itself, so one nobody has allowed after a week is dropped, with tokens and replay records past their date.
export async function pruneAiClients(env: Env, now = Date.now()): Promise<void> {
  const db = securityDb(env);
  const today = new Date(now);
  const allowed = db.select({ id: oauthConsent.id }).from(oauthConsent).where(eq(oauthConsent.clientId, oauthClient.clientId));
  await db.batch([
    db.delete(oauthAccessToken).where(lt(oauthAccessToken.expiresAt, today)),
    db.delete(oauthRefreshToken).where(lt(oauthRefreshToken.expiresAt, today)),
    db.delete(oauthClientAssertion).where(lt(oauthClientAssertion.expiresAt, today)),
    db.delete(oauthClient).where(and(lt(oauthClient.createdAt, new Date(now - ABANDONED_MS)), not(exists(allowed)))),
  ]);
}
