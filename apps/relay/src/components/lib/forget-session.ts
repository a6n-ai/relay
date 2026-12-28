import type { AnyRouter } from "@tanstack/react-router";
import { clearMailRail } from "../mail/use-mail-rail";
import { shellCache } from "./shell-cache";
import { forgetShownWorkspace } from "./tab-workspace";

// Everything the browser remembers describes one person in one workspace. Call on sign-out and on a workspace switch.
export function forgetSession(router: AnyRouter): void {
  shellCache.clear();
  router.clearCache();
  clearMailRail();
  forgetShownWorkspace();
}
