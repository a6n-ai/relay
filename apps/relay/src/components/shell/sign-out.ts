import { useRouter } from "@tanstack/react-router";
import { authFetch } from "../lib/auth-fetch";
import { forgetSession } from "../lib/forget-session";

export function useSignOut() {
  const router = useRouter();
  return async () => {
    await authFetch("/sign-out", {});
    // Cached pages belong to the person who just left; the next one to sign in must not see them.
    forgetSession(router);
    await router.navigate({ to: "/sign-in" });
  };
}
