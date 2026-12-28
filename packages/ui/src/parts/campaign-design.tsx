import { Button } from "@foundry/ui/button";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { EmailPreview } from "./email-preview";
import { ErrorToast, failureCopy } from "./error-state";

/** The email as the host's editor holds it. Only the host and Relay read `content`. */
export type EmailDesign = { subject: string; previewText: string; replyTo?: string; content: unknown };
export type DesignCheck = { id: string; text: string; blocking: boolean };
export type DesignReview = { html: string; checks: DesignCheck[] };

/** The host's visual email editor. Without it the form shows its own HTML box. */
export type DesignSlot = {
  /** What the editor opens with, and the revision it was read at: 0 for a new campaign. */
  opened: { value: EmailDesign; rev: number; canUndo: boolean; imported: boolean };
  save: (id: string, input: { rev: number; value: EmailDesign; keep?: "conversion" }) => Promise<{ rev: number }>;
  /** The saved email as it will be sent, with anything wrong with it. */
  review: (id: string) => Promise<DesignReview>;
  undo: (id: string, rev: number) => Promise<{ rev: number; value: EmailDesign }>;
  /** Sends a test to the person who is signed in. */
  sendTest: (id: string) => Promise<void>;
  render: (props: { value: EmailDesign; onChange: (next: EmailDesign) => void; readOnly: boolean; from: string; onBeforeConvert: () => Promise<void> }) => ReactNode;
};

/** Holds the design between saves. Every save names the revision it started from, so an older copy never replaces newer work. */
export function useDesign(slot: DesignSlot | undefined) {
  const [value, setValue] = useState(slot?.opened.value);
  const [canUndo, setCanUndo] = useState(slot?.opened.canUndo ?? false);
  // The form's saves are queued and read the newest email when their turn comes.
  const latest = useRef(value);
  const saved = useRef(value);
  const rev = useRef(slot?.opened.rev ?? 0);
  const keep = useRef<"conversion" | undefined>(undefined);
  const imported = useRef(slot?.opened.imported ?? false);

  const show = (next: EmailDesign) => {
    latest.current = next;
    setValue(next);
  };

  return {
    value,
    canUndo,
    change: show,
    /** The next save keeps the email from before a switch between visual and HTML. */
    keepBefore: () => void (keep.current = "conversion"),
    async save(id: string) {
      const next = latest.current;
      if (!slot || !next || next === saved.current) return;
      const kept = keep.current;
      rev.current = (await slot.save(id, { rev: rev.current, value: next, ...(kept ? { keep: kept } : {}) })).rev;
      saved.current = next;
      if (keep.current === kept) keep.current = undefined;
      if (kept || imported.current) setCanUndo(true);
      imported.current = false;
    },
    async undo(id: string) {
      if (!slot) return;
      const back = await slot.undo(id, rev.current);
      rev.current = back.rev;
      saved.current = back.value;
      show(back.value);
      setCanUndo(false);
    },
  };
}

type ReviewState = { data?: DesignReview; error?: string };

/** Reads the saved email when the last step opens. `id` is undefined until then. */
export function useDesignReview(slot: DesignSlot | undefined, id: string | undefined) {
  const [state, setState] = useState<ReviewState>({});
  const [attempt, setAttempt] = useState(0);
  const review = useRef(slot?.review);
  useEffect(() => {
    review.current = slot?.review;
  });
  useEffect(() => {
    if (!id || !review.current) return;
    let current = true;
    setState({});
    review.current(id).then(
      (data) => {
        if (current) setState({ data });
      },
      (e: unknown) => {
        if (current) setState({ error: failureCopy(e) });
      },
    );
    return () => {
      current = false;
    };
  }, [id, attempt]);
  return { ...state, retry: () => setAttempt((n) => n + 1) };
}

/** The last step's look at the email: what is wrong with it, a test, and the email itself. */
export function DesignReviewPanel({ review, samples, onTest }: { review: ReviewState & { retry: () => void }; samples: Record<string, string>; onTest?: () => Promise<void> }) {
  const [test, setTest] = useState<{ pending: boolean; note?: string; error?: string }>({ pending: false });
  if (review.error)
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
        <span>Could not check the email. {review.error}</span>
        <Button variant="outline" onClick={review.retry}>
          Check again
        </Button>
      </div>
    );
  if (!review.data)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Checking the email
      </p>
    );
  const sendTest = async () => {
    setTest({ pending: true });
    try {
      await onTest?.();
      setTest({ pending: false, note: "Test sent to your email" });
    } catch (e) {
      setTest({ pending: false, error: failureCopy(e) });
    }
  };
  return (
    <div className="grid gap-4">
      {review.data.checks.length > 0 ? (
        <ul className="grid gap-1 text-sm">
          {review.data.checks.map((c) => (
            <li key={c.id} role={c.blocking ? "alert" : undefined} className={c.blocking ? "text-destructive" : "text-muted-foreground"}>
              {c.text}
            </li>
          ))}
        </ul>
      ) : null}
      {onTest ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" disabled={test.pending} onClick={() => void sendTest()}>
            {test.pending ? "Sending" : "Send test"}
          </Button>
          {test.note ? (
            <span role="status" className="text-sm text-muted-foreground">
              {test.note}
            </span>
          ) : null}
          <ErrorToast message={test.error} />
        </div>
      ) : null}
      <EmailPreview html={review.data.html} samples={samples} />
    </div>
  );
}
