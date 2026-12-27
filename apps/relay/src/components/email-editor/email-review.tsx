import type { ShowTarget } from "@foundry/editor/protocol";
import { useRef, useState } from "react";
import type { EmailCheck, EmailChecks, InboxLook } from "../../shared/email-check";
import { errorText } from "../lib/error-text";

export type Checked = { state: "loading" } | { state: "ready"; data: EmailChecks } | { state: "failed"; message: string };
const LOADING = { state: "loading" } as const;
const FAILED = "Could not check for problems.";

/** Checks the saved email each time `start` is called, so call it after the draft is saved. */
export function useEmailChecks(check: () => Promise<EmailChecks | null>) {
  const [checks, setChecks] = useState<Checked>(LOADING);
  const latest = useRef(0);
  function start() {
    const run = ++latest.current;
    setChecks(LOADING);
    check().then(
      (data) => run === latest.current && setChecks(data ? { state: "ready", data } : { state: "failed", message: FAILED }),
      (err) => run === latest.current && setChecks({ state: "failed", message: errorText(err, FAILED) }),
    );
  }
  return { checks, blocked: checks.state === "ready" && checks.data.checks.some((c) => c.blocking), start };
}

type Show = (target: ShowTarget) => void;

function CheckList({ title, checks, onShow }: { title: string; checks: EmailCheck[]; onShow: Show }) {
  if (checks.length === 0) return null;
  return (
    <section className="grid gap-1 text-sm">
      <h3 className="font-medium">{title}</h3>
      <ul className="grid list-disc gap-1 pl-5">
        {checks.map((c) => (
          <li key={c.id}>
            {c.target ? (
              <button type="button" className="text-left underline-offset-4 hover:underline" onClick={() => c.target && onShow(c.target)}>
                {c.text}
              </button>
            ) : (
              c.text
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function InboxPreview({ inbox }: { inbox: InboxLook }) {
  return (
    <section className="grid gap-1 text-sm">
      <h3 className="font-medium">In the inbox</h3>
      <div className="min-w-0 rounded-md border px-3 py-2">
        <p className="truncate font-medium">{inbox.from ?? "Your sender address"}</p>
        <p className="truncate">{inbox.subject || "(no subject)"}</p>
        <p className="text-muted-foreground truncate">{inbox.preview || "No text to show"}</p>
      </div>
    </section>
  );
}

/** How an inbox lists the email, and what is wrong with it. */
export function EmailReview({ checks, onShow }: { checks: Checked; onShow: Show }) {
  if (checks.state !== "ready") {
    return (
      <p role="status" className="text-muted-foreground text-sm">
        {checks.state === "loading" ? "Checking for problems…" : checks.message}
      </p>
    );
  }
  const { inbox, checks: found } = checks.data;
  return (
    <>
      {inbox ? <InboxPreview inbox={inbox} /> : null}
      <CheckList title="Fix first" checks={found.filter((c) => c.blocking)} onShow={onShow} />
      <CheckList title="Worth checking" checks={found.filter((c) => !c.blocking && !c.apps)} onShow={onShow} />
      <CheckList title="Won't work in every email app" checks={found.filter((c) => c.apps)} onShow={onShow} />
      {found.length === 0 ? <p className="text-muted-foreground text-sm">No problems found</p> : null}
    </>
  );
}
