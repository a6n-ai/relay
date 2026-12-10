import type { Permission } from "./permissions";

// The only grants an app server can put in a browser token: staff screens, never access, sending setup or keys.
export const GRANTABLE = {
  campaign: ["read", "write", "send"],
  list: ["read", "write", "import"],
  template: ["read", "write"],
  log: ["read"],
} as const satisfies Permission;

export const TOKEN_PREFIX = "rs_";
export const DEFAULT_TTL_SECONDS = 600;
export const MAX_TTL_SECONDS = 1800;
export const SUBJECT_ID_MAX = 200;
