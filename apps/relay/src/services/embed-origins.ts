import { eq } from "drizzle-orm";
import { securityDb } from "../db/security/client";
import { app } from "../db/security/schema";
import type { Env } from "../env";
import { MAX_ORIGINS, parseOrigin } from "../shared/embed";
import { RelayError } from "../shared/errors";
import { ownApp } from "./apps";
import { audit, type Principal } from "./principal";

function normalise(value: unknown): string {
  const origin = parseOrigin(value);
  if (!origin) throw new RelayError("invalid input");
  return origin;
}

export async function embedOrigins(env: Env, appId: string): Promise<string[]> {
  const [row] = await securityDb(env).select({ origins: app.embedOrigins }).from(app).where(eq(app.id, appId));
  return row ? (JSON.parse(row.origins) as string[]) : [];
}

export async function getEmbedOrigins(env: Env, p: Principal, appId: string): Promise<string[]> {
  await ownApp(env, p, appId);
  return embedOrigins(env, appId);
}

export async function setEmbedOrigins(env: Env, p: Principal, appId: string, origins: unknown): Promise<string[]> {
  await ownApp(env, p, appId);
  if (!Array.isArray(origins) || origins.length > MAX_ORIGINS) throw new RelayError("invalid input");
  const clean = [...new Set(origins.map(normalise))];
  await securityDb(env).update(app).set({ embedOrigins: JSON.stringify(clean), updatedAt: new Date() }).where(eq(app.id, appId));
  await audit(env, p, "app.embed_origins.set", appId, { origins: clean });
  return clean;
}
