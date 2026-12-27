import { CircleAlertIcon, CircleCheckIcon, CircleDashedIcon, CircleIcon } from "lucide-react";
import type { ReactNode } from "react";

const STATE = {
  done: { icon: <CircleCheckIcon className="size-4 text-success" aria-hidden />, label: "Done" },
  current: { icon: <CircleIcon className="size-4" aria-hidden />, label: "Current step" },
  failed: { icon: <CircleAlertIcon className="size-4 text-destructive" aria-hidden />, label: "Needs attention" },
  next: { icon: <CircleDashedIcon className="size-4 text-muted-foreground" aria-hidden />, label: "Next" },
};

/** Adding a domain, one step under the other: the add page holds the first, the domain's own page the rest. */
export function SetupSteps({ label = "Domain setup", children }: { label?: string; children: ReactNode }) {
  return (
    <ol className="flex min-w-0 flex-col" aria-label={label}>
      {children}
    </ol>
  );
}

export function SetupStep({
  state,
  title,
  description,
  action,
  children,
}: {
  state: keyof typeof STATE;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li className="group flex min-w-0 gap-4" aria-current={state === "current" || state === "failed" ? "step" : undefined}>
      <div className="flex flex-col items-center gap-2 pt-1">
        {STATE[state].icon}
        <span className="w-px flex-1 bg-border group-last:hidden" aria-hidden />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-6 pb-10 group-last:pb-0">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className={state === "next" ? "text-base font-semibold text-muted-foreground" : "text-base font-semibold"}>
              {title}
              <span className="sr-only"> ({STATE[state].label})</span>
            </h2>
            {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
          </div>
          {action}
        </div>
        {children}
      </div>
    </li>
  );
}
