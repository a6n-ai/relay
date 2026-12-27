import { Button } from "@foundry/ui/admin/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@foundry/ui/dialog";
import { useEffect, useState } from "react";
import { FormActions, FormBody } from "../form/form-parts";
import { signInErrorText } from "../../shared/sign-in";
import { Hint } from "../form/text";
import { authFetch } from "../lib/auth-fetch";
import { showError } from "@foundry/ui/toast";

export const LINK_MARKER = "sign-in-methods";

// Linking runs through Better Auth's /link-social, the only flow that may attach Google to a platform admin.
export function SignInMethodsDialog({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  const [linked, setLinked] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    showError(signInErrorText(new URLSearchParams(window.location.search).get("error") ?? undefined));
    void authFetch<{ providerId?: string; provider?: string }[]>("/list-accounts").then((res) => {
      if (res.ok && res.data) setLinked(res.data.some((r) => (r.providerId ?? r.provider) === "google"));
      else {
        setFailed(true);
        showError("Could not load your sign-in methods.");
      }
    });
  }, []);

  async function linkGoogle() {
    setPending(true);
    const res = await authFetch<{ url?: string }>("/link-social", {
      provider: "google",
      callbackURL: window.location.pathname,
      errorCallbackURL: `${window.location.pathname}?${LINK_MARKER}=1`,
    });
    if (!res.ok || !res.data?.url) {
      showError("Could not start linking Google. Try again.");
      setPending(false);
      return;
    }
    window.location.assign(res.data.url);
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Sign-in methods</DialogTitle>
        </DialogHeader>
        <FormBody as="div">
          <Hint size="xs">Email code is always available.</Hint>
          <p className="text-sm">{failed ? "Could not load your sign-in methods. Close this and try again." : linked === null ? "Checking Google…" : linked ? "Google is linked to your account." : "Google is not linked."}</p>
          <FormActions cancel cancelLabel="Close">
            {linked === false ? (
              <Button type="button" onClick={linkGoogle} disabled={pending}>
                Link Google
              </Button>
            ) : null}
          </FormActions>
        </FormBody>
      </DialogContent>
    </Dialog>
  );
}
