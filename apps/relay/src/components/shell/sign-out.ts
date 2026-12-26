import { useRouter } from "@tanstack/react-router";
import { authFetch } from "../lib/auth-fetch";
import { shellCache } from "../lib/shell-cache";
import { clearMailRail } from "../mail/use-mail-rail";

export function useSignOut() {
  const router = useRouter();
  return async () => {
    await authFetch("/sign-out", {});
    shellCache.clear();
    // Cached pages belong to the person who just left; the next one to sign in must not see them.
    router.clearCache();
    clearMailRail();
    await router.navigate({ to: "/sign-in" });
  };
}
