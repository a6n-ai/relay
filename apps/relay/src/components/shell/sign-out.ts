import { useRouter } from "@tanstack/react-router";
import { authFetch } from "../lib/auth-fetch";
import { clearShell } from "../lib/shell-cache";
import { clearMailRail } from "../mail/use-mail-rail";

export function useSignOut() {
  const router = useRouter();
  return async () => {
    await authFetch("/sign-out", {});
    clearShell();
    clearMailRail();
    await router.navigate({ to: "/sign-in" });
  };
}
