import { eq } from "drizzle-orm";
import { securityDb } from "../db/security/client";
import { app } from "../db/security/schema";
import type { Env } from "../env";
import { RelayError } from "../shared/errors";
import { ownApp } from "./apps";
import { audit, type Principal } from "./principal";

const MAX_ORIGINS = 10;

function normalise(value: unknown): string {
  if (typeof value !== "string" || value.includes("*")) throw new RelayError("invalid input");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new RelayError("invalid input");
  }
  if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash || url.username || url.password) throw new RelayError("invalid input");
  return url.origin;
}

export async function embedOrigins(env: Env, appId: string): Promise<string[]> {
  const [row] = await securityDb(env).select({ origins: app.embedOrigins }).from(app).where(eq(app.id, appId));
  return row ? (JSON.parse(row.origins) as string[]) : [];
}

export async function setEmbedOrigins(env: Env, p: Principal, appId: string, origins: unknown): Promise<string[]> {
  await ownApp(env, p, appId);
  if (!Array.isArray(origins) || origins.length > MAX_ORIGINS) throw new RelayError("invalid input");
  const clean = [...new Set(origins.map(normalise))];
  await securityDb(env).update(app).set({ embedOrigins: JSON.stringify(clean), updatedAt: new Date() }).where(eq(app.id, appId));
  await audit(env, p, "app.embed_origins.set", appId, { origins: clean });
  return clean;
}
