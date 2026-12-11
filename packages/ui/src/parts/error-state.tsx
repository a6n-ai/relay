import { Button } from "@foundry/ui/button";
import { RelayError } from "@relay/sdk";
import { EmptyState } from "./empty-state";

export const DENIED = "You don't have access to this";

// The API decides who sees what; a 403 is shown as a plain state, never hidden or retried.
export function ErrorState({ error, onRetry }: { error: RelayError; onRetry: () => void }) {
  if (error.status === 403) return <EmptyState title={DENIED} description="Ask a workspace owner or admin if you need access." />;
  return (
    <EmptyState
      title="Something went wrong"
      description={error.status >= 400 && error.status < 500 ? error.message : "Try again in a moment."}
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

export function FormError({ message }: { message: string | null | undefined }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-sm text-destructive">
      {message}
    </p>
  );
}
