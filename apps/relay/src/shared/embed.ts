import type { Permission } from "./permissions";

// The only grants an app server can put in a browser token: staff screens, never access, sending setup or keys.
export const GRANTABLE = {
  campaign: ["read", "write", "send"],
  list: ["read", "write", "import"],
  template: ["read", "write"],
  log: ["read"],
  suppression: ["read", "write"],
  automation: ["read", "write"],
} as const satisfies Permission;

export const TOKEN_PREFIX = "rs_";
export const DEFAULT_TTL_SECONDS = 600;
export const MAX_TTL_SECONDS = 1800;
export const SUBJECT_ID_MAX = 200;
export const MAX_ORIGINS = 10;

// One website as the browser sends it: https, exact host, no path. Null when it is not one.
export function parseOrigin(value: unknown): string | null {
  if (typeof value !== "string" || value.includes("*")) return null;
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash || url.username || url.password) return null;
  return url.origin;
}
