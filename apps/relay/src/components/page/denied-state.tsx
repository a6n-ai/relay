import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { useMatch, useRouter } from "@tanstack/react-router";
import { type ReactNode, useEffect } from "react";
import { codeOf, isDenied, type ErrorCode } from "../../shared/errors";
import { isSuspended } from "../../shared/limits";
import type { Shell } from "../../shared/views";
import { errorText } from "../lib/error-text";

type DeniedReason = "no-workspace" | "suspended" | "not-allowed" | "not-found";

const COPY: Record<DeniedReason, { title: string; body: string }> = {
  "no-workspace": {
    title: "No workspace yet",
    body: "Ask a workspace owner to add you to a workspace, or start your own.",
  },
  suspended: {
    title: "This workspace is suspended",
    body: "Its apps, domains and members are read-only until Relay reinstates it.",
  },
  "not-allowed": {
    title: "Not available to your role",
    body: "Ask a workspace owner or admin if you need access to this page.",
  },
  "not-found": {
    title: "Not found",
    body: "It doesn't exist or isn't shared with you.",
  },
};

export function deniedReason(shell: Shell | undefined, code?: ErrorCode): DeniedReason {
  if (isSuspended(shell?.active?.status) || code === "workspace suspended") return "suspended";
  if (!shell?.active || code === "no workspace") return "no-workspace";
  return "not-allowed";
}

// The centred title-and-hint panel the denied, not-found and root 404 states share.
export function StateMessage({ title, body, as: Tag = "div", heading, children, ...rest }: { title: string; body: string; as?: "div" | "main"; heading?: "h2"; children?: ReactNode; role?: "status" }) {
  return (
    <Tag className="p-6" {...rest}>
      <EmptyState title={title} description={body} headingLevel={heading ? 2 : 1} actions={children} />
    </Tag>
  );
}

export function DeniedState({ reason, label }: { reason: DeniedReason; label?: string }) {
  const { title, body } = COPY[reason];
  return <StateMessage role="status" heading="h2" title={label ?? title} body={body} />;
}

// Route error boundary for everything under _app. A child loader that fails renders the router default on the server, so this is also registered as defaultErrorComponent.
const STALE_BUILD = /dynamically imported module|importing a module script|unable to preload|server function/i;

// After a deploy an open tab still points at the old build's files and server-function ids, so the first navigation fails until the page is reloaded. Reload once on its own; the stamp stops a real fault from looping.
function reloadOnStaleBuild(error: unknown) {
  if (!(error instanceof Error) || !STALE_BUILD.test(error.message)) return;
  const last = Number(sessionStorage.getItem("relay:stale-reload") ?? 0);
  if (Date.now() - last < 30_000) return;
  sessionStorage.setItem("relay:stale-reload", String(Date.now()));
  location.reload();
}

export function AppError({ error }: { error: unknown }) {
  useEffect(() => reloadOnStaleBuild(error), [error]);
  // Outside _app (sign-in, invite) there is no match, so the shell is undefined and only the generic copy can show.
  const shell = useMatch({ from: "/_app", shouldThrow: false, select: (m) => m.context.shell });
  const router = useRouter();
  const code = codeOf(error);
  // A stale link, a deleted record or another workspace's record is not a crash.
  if (code === "not found") return <DeniedState reason="not-found" />;
  if (!isDenied(code)) {
    return (
      <div role="alert" className="p-6">
        <EmptyState title="Something went wrong" description={errorText(error)} actions={<Button label="Try again" variant="secondary" onClick={() => void router.invalidate()} />} />
      </div>
    );
  }
  return <DeniedState reason={deniedReason(shell, code)} />;
}
