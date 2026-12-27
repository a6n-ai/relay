import { Checkbox } from "@foundry/ui/admin/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@foundry/ui/dialog";
import { Label } from "@foundry/ui/label";
import { showError, toast } from "@foundry/ui/admin/toast";
import { type FormEvent, useEffect, useState } from "react";
import { passwordStatusFn, setPasswordFn } from "../../console/password.fns";
import { PASSWORD_MAX, PASSWORD_MIN } from "../../shared/limits";
import { FormActions, FormBody } from "../form/form-parts";
import { Hint } from "../form/text";
import { TextField } from "../form/text-field";
import { authFetch } from "../lib/auth-fetch";
import { errorText } from "../lib/error-text";

// A link that carries this opens the dialog, e.g. straight after a mailbox invite is accepted.
export const PASSWORD_MARKER = "password";

// Setting goes through a server function (setPassword has no HTTP route); changing goes through Better Auth with the current password.
export function PasswordDialog({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  const [hasPassword, setHasPassword] = useState<boolean | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [others, setOthers] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    passwordStatusFn().then(
      (r) => setHasPassword(r.hasPassword),
      (err) => {
        setFailed(true);
        showError(errorText(err, "Could not load your password settings."));
      },
    );
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (next.length < PASSWORD_MIN || next.length > PASSWORD_MAX) return showError(`Use ${PASSWORD_MIN} to ${PASSWORD_MAX} characters.`);
    if (next !== confirm) return showError("The passwords do not match.");
    setPending(true);
    try {
      if (hasPassword) {
        const res = await authFetch("/change-password", { currentPassword: current, newPassword: next, revokeOtherSessions: others });
        if (res.error) return showError(res.error);
        if (res.status === 403) return showError("Sign in again to set a password.");
        if (!res.ok) return showError(res.status === 400 ? "Your current password is wrong." : "Could not change the password. Try again.");
      } else {
        await setPasswordFn({ data: { newPassword: next } });
      }
      toast.success(hasPassword ? "Password changed" : "Password set");
      onOpenChange(false);
    } catch (err) {
      showError(errorText(err, "Could not save the password."));
    } finally {
      setPending(false);
    }
  }

  const needsCurrent = Boolean(hasPassword) && !current;
  const title = hasPassword === null ? "Password" : hasPassword ? "Change password" : "Set password";

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <FormBody onSubmit={submit}>
          {hasPassword === null ? (
            <p className="text-sm">{failed ? "Could not load your password settings. Close this and try again." : "Loading…"}</p>
          ) : (
            <>
              <Hint size="xs">{hasPassword ? `At least ${PASSWORD_MIN} characters.` : `At least ${PASSWORD_MIN} characters. You can still sign in with an email code.`}</Hint>
              {hasPassword ? (
                <TextField id="current-password" label="Current password" type="password" autoComplete="current-password" maxLength={PASSWORD_MAX} value={current} onChange={(e) => setCurrent(e.target.value)} wide />
              ) : null}
              <TextField id="new-password" label="New password" type="password" autoComplete="new-password" minLength={PASSWORD_MIN} maxLength={PASSWORD_MAX} value={next} onChange={(e) => setNext(e.target.value)} wide />
              <TextField id="confirm-password" label="Confirm new password" type="password" autoComplete="new-password" maxLength={PASSWORD_MAX} value={confirm} onChange={(e) => setConfirm(e.target.value)} wide />
              {hasPassword ? (
                <Label className="font-normal">
                  <Checkbox checked={others} onCheckedChange={(on) => setOthers(on === true)} />
                  Sign out my other sessions
                </Label>
              ) : null}
            </>
          )}
          <FormActions
            cancel
            submitLabel={hasPassword === null ? undefined : title}
            pending={pending}
            pendingLabel="Saving…"
            disabled={!next || !confirm || needsCurrent}
            disabledReason={needsCurrent ? "Enter your current password." : "Enter and confirm the new password."}
          />
        </FormBody>
      </DialogContent>
    </Dialog>
  );
}
