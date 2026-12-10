import { eq, lte } from "drizzle-orm";
import { securityDb } from "../db/security/client";
import { apiKey, embedSession, workspace } from "../db/security/schema";
import type { Env } from "../env";
import { DEFAULT_TTL_SECONDS, GRANTABLE, MAX_TTL_SECONDS, SUBJECT_ID_MAX, TOKEN_PREFIX } from "../shared/embed";
import { RelayError } from "../shared/errors";
import type { Permission } from "../shared/permissions";
import { embedOrigins } from "./embed-origins";
import { audit, type KeyPrincipal, type TokenPrincipal } from "./principal";

export type MintInput = { subject: { id: string; name?: string; email?: string }; grants: Permission; origin: string; ttlSeconds?: number };

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const hashToken = async (token: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));

function newToken(): string {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  return TOKEN_PREFIX + btoa(String.fromCharCode(...raw)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

// Every action named must be one GRANTABLE gives; anything else, or nothing at all, is refused.
function cleanGrants(grants: unknown): Record<string, string[]> {
  if (typeof grants !== "object" || grants === null || Array.isArray(grants)) throw new RelayError("invalid input");
  const allowed = GRANTABLE as Record<string, readonly string[]>;
  const out: Record<string, string[]> = {};
  for (const [resource, actions] of Object.entries(grants)) {
    if (!Object.hasOwn(allowed, resource) || !Array.isArray(actions) || actions.length === 0) throw new RelayError("invalid input");
    for (const a of actions) if (typeof a !== "string" || !allowed[resource].includes(a)) throw new RelayError("invalid input");
    out[resource] = [...new Set(actions as string[])];
  }
  if (!Object.keys(out).length) throw new RelayError("invalid input");
  return out;
}

export async function mintSession(env: Env, key: KeyPrincipal, input: MintInput): Promise<{ token: string; expiresAt: number }> {
  const grants = cleanGrants(input.grants);
  const subjectId = input.subject?.id;
  if (typeof subjectId !== "string" || !subjectId || subjectId.length > SUBJECT_ID_MAX) throw new RelayError("invalid input");
  const subjectName = typeof input.subject.name === "string" ? input.subject.name.slice(0, SUBJECT_ID_MAX) : null;
  const ttl = input.ttlSeconds ?? DEFAULT_TTL_SECONDS;
  if (typeof ttl !== "number" || !Number.isFinite(ttl) || ttl < 1) throw new RelayError("invalid input");
  if (typeof input.origin !== "string" || !(await embedOrigins(env, key.appId)).includes(input.origin)) throw new RelayError("origin not registered");

  const now = Date.now();
  const expiresAt = now + Math.min(Math.floor(ttl), MAX_TTL_SECONDS) * 1000;
  const token = newToken();
  const [row] = await securityDb(env)
    .insert(embedSession)
    .values({
      tokenHash: await hashToken(token),
      keyId: key.keyId,
      workspaceId: key.workspaceId,
      appId: key.appId,
      subjectId,
      subjectName,
      grants: JSON.stringify(grants),
      origin: input.origin,
      expiresAt,
      createdAt: now,
    })
    .returning({ id: embedSession.id });
  await audit(env, key, "embed_session.mint", row.id, { subjectId, origin: input.origin, grants, expiresAt });
  return { token, expiresAt };
}

// One indexed read by hash, then the parent key, workspace and app origins: revoking, deleting, suspending or unregistering the origin ends the token.
export async function resolveSession(env: Env, token: string): Promise<TokenPrincipal | null> {
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  const db = securityDb(env);
  const [row] = await db.select().from(embedSession).where(eq(embedSession.tokenHash, await hashToken(token)));
  if (!row || row.expiresAt <= Date.now()) return null;
  const [key] = await db
    .select({ enabled: apiKey.enabled, referenceId: apiKey.referenceId, expiresAt: apiKey.expiresAt })
    .from(apiKey)
    .where(eq(apiKey.id, row.keyId));
  if (!key?.enabled || key.referenceId !== row.workspaceId || (key.expiresAt && key.expiresAt.getTime() <= Date.now())) return null;
  const [ws] = await db.select({ status: workspace.status }).from(workspace).where(eq(workspace.id, row.workspaceId));
  if (ws?.status !== "active") return null;
  if (!(await embedOrigins(env, row.appId)).includes(row.origin)) return null;
  return {
    workspaceId: row.workspaceId,
    appId: row.appId,
    userId: null,
    keyId: row.keyId,
    grants: [JSON.parse(row.grants)],
    subject: row.subjectName ? { id: row.subjectId, name: row.subjectName } : { id: row.subjectId },
    tokenId: row.id,
    origin: row.origin,
  };
}

export async function pruneExpiredSessions(env: Env, now = Date.now()): Promise<number> {
  const rows = await securityDb(env).delete(embedSession).where(lte(embedSession.expiresAt, now)).returning({ id: embedSession.id });
  return rows.length;
}
