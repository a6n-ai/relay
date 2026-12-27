import { Button } from "@foundry/ui/button";
import { showError } from "@foundry/ui/toast";
import { RelayError } from "@relay/sdk";
import { useEffect } from "react";
import { EmptyState } from "./empty-state";

export const DENIED = "You don't have access to this";

// The API decides who sees what; a 403 is shown as a plain state, never hidden or retried.
export function ErrorState({ error, onRetry }: { error: RelayError; onRetry: () => void }) {
  const denied = error.status === 403;
  const description = error.status >= 400 && error.status < 500 ? error.message : "Try again in a moment.";
  useEffect(() => {
    if (!denied) showError(`Something went wrong. ${description}`);
  }, [denied, description]);
  if (denied) return <EmptyState title={DENIED} description="Ask a workspace owner or admin if you need access." />;
  return (
    <EmptyState
      title="Something went wrong"
      description={description}
      action={
        <Button variant="outline" onClick={onRetry}>
          Try again
        </Button>
      }
    />
  );
}

// A refused action reads the same as a refused screen, not the raw server word.
export const errorCopy = (e: RelayError | undefined): string | undefined => (e ? (e.status === 403 ? DENIED : e.message) : undefined);

// An action handed in by the host may fail with a plain Error whose message is already the words to show.
export const failureCopy = (e: unknown): string => (e instanceof RelayError ? (errorCopy(e) ?? e.message) : e instanceof Error ? e.message : "Request failed");

/** Shows an action's error as a toast. The message must clear between attempts, so the same failure shows again. */
export function ErrorToast({ message }: { message: string | null | undefined }) {
  useEffect(() => showError(message), [message]);
  return null;
}
