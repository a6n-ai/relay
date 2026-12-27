import { Spinner } from "@foundry/ui/admin/spinner";
import { Button } from "@foundry/ui/button";
import { useState, type ReactNode } from "react";
import { ErrorToast, failureCopy } from "./error-state";

export type Step = {
  key: string;
  label: string;
  /** Why Continue is blocked on this step; null or absent lets the user move on. */
  blocked?: string | null;
  content: ReactNode;
};

type Props = {
  steps: Step[];
  /** The host owns the current step, so it can live in the URL. */
  step: string;
  onStep: (key: string) => void;
  /** Runs before moving forward, e.g. saving the draft. Resolve false to keep the user on the step. */
  onBefore?: (from: string, to: string) => Promise<boolean>;
  /** The last step's primary button. */
  finish: { label: string; onFinish: () => Promise<void>; blocked?: string | null };
  /** Extra buttons beside Back and Continue, e.g. Save draft. */
  actions?: ReactNode;
};

/** Nav, the current step's panel and the footer buttons. Gating, saving and step state stay with the host, so any flow can use it. */
export function Stepper({ steps, step, onStep, onBefore, finish, actions }: Props) {
  const [state, setState] = useState<{ pending: boolean; error?: string }>({ pending: false });
  const at = Math.max(0, steps.findIndex((s) => s.key === step));
  const current = steps[at]!;
  const last = at === steps.length - 1;
  const blocked = last ? finish.blocked : current.blocked;

  const go = async () => {
    if (blocked) return;
    setState({ pending: true });
    try {
      if (last) await finish.onFinish();
      else {
        const to = steps[at + 1]!.key;
        if (onBefore && !(await onBefore(current.key, to))) {
          setState({ pending: false });
          return;
        }
        onStep(to);
      }
      setState({ pending: false });
    } catch (e) {
      setState({ pending: false, error: failureCopy(e) });
    }
  };

  return (
    <div className="grid gap-6">
      <nav aria-label="Steps">
        <ol className="flex flex-wrap gap-2 text-sm">
          {steps.map((s, i) => (
            <li key={s.key} aria-current={i === at ? "step" : undefined} className="flex items-center gap-2">
              <button
                type="button"
                disabled={i > at}
                onClick={() => onStep(s.key)}
                className={`flex items-center gap-2 rounded-(--ui-radius-control) px-2 py-1 disabled:opacity-50 ${i === at ? "font-medium text-foreground" : "text-muted-foreground"}`}
              >
                <span aria-hidden className="tabular-nums">
                  {i + 1}
                </span>
                {s.label}
              </button>
              {i < steps.length - 1 ? (
                <span aria-hidden className="text-muted-foreground">
                  /
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      </nav>

      <div>{current.content}</div>

      <div className="grid gap-2">
        <ErrorToast message={state.error} />
        {blocked ? <p className="text-sm text-muted-foreground">{blocked}</p> : null}
        <div className="flex flex-wrap items-center gap-2">
          {at > 0 ? (
            <Button variant="ghost" onClick={() => onStep(steps[at - 1]!.key)}>
              Back
            </Button>
          ) : null}
          {actions}
          <Button className="ml-auto" aria-busy={state.pending} disabled={Boolean(blocked) || state.pending} onClick={() => void go()}>
            {state.pending ? <Spinner size="sm" aria-hidden="true" /> : null}
            {last ? finish.label : "Continue"}
          </Button>
        </div>
      </div>
    </div>
  );
}
