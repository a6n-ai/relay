import { createFileRoute, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { AuthButton, AuthCard, AuthText } from "../components/auth-card";
import { FormError } from "../components/form/form-parts";
import { authFetch } from "../components/lib/auth-fetch";
import { fetchAiRequest } from "../console/ai.fns";
import { AI_SCOPES } from "../shared/ai-scopes";

const text = (v: unknown) => (typeof v === "string" ? v : "");

export const Route = createFileRoute("/connect")({
  head: () => ({ meta: [{ title: "Connect an AI app to Relay" }, { name: "robots", content: "noindex" }] }),
  validateSearch: (search: Record<string, unknown>) => search,
  loaderDeps: ({ search }) => ({ clientId: text(search.client_id), redirectUri: text(search.redirect_uri), scope: text(search.scope) }),
  loader: async ({ deps, location }) => {
    if (!deps.clientId || !deps.redirectUri) return null;
    const request = await fetchAiRequest({ data: deps });
    if (request === "signed-out") throw redirect({ href: `/sign-in${location.searchStr}` });
    return request;
  },
  component: Connect,
});

function Connect() {
  const request = Route.useLoaderData();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!request) {
    return (
      <AuthCard title="This link no longer works">
        <AuthText>Go back to your AI app and connect Relay again.</AuthText>
      </AuthCard>
    );
  }

  async function answer(accept: boolean) {
    setPending(true);
    setError(null);
    const res = await authFetch<{ url?: string }>("/oauth2/consent", { accept, oauth_query: window.location.search.slice(1) });
    if (res.ok && res.data?.url) return window.location.assign(res.data.url);
    setPending(false);
    setError(res.error ?? "This request has expired. Go back to your AI app and connect Relay again.");
  }

  // Back to sign-in with the same request, so the AI app is still waiting for an answer.
  async function switchAccount() {
    setPending(true);
    await authFetch("/sign-out", {});
    window.location.assign(`/sign-in${window.location.search}`);
  }

  return (
    <AuthCard title={`Let ${request.name} use Relay?`}>
      <AuthText>
        It will act as <span className="break-all text-foreground">{request.person}</span>, within your role in each workspace.
      </AuthText>
      <div className="flex flex-col gap-3 text-base">
        <h2 className="text-sm text-muted-foreground">It will be able to</h2>
        <ul className="flex list-disc flex-col gap-2 pl-5">
          {request.scopes.map((s) => (
            <li key={s}>{AI_SCOPES[s]}</li>
          ))}
        </ul>
      </div>
      <p className="text-sm text-muted-foreground">
        {request.onThisComputer ? "You will return to an app on this computer." : <>You will return to <span className="break-all text-foreground">{request.returnsTo}</span>.</>} Relay has not checked
        this app. Allow it only if you just asked it to connect.
      </p>
      <FormError message={error} />
      <div className="flex flex-col gap-3">
        <AuthButton disabled={pending} onClick={() => answer(true)}>
          Allow
        </AuthButton>
        <AuthButton variant="outline" disabled={pending} onClick={() => answer(false)}>
          Cancel
        </AuthButton>
        <AuthButton variant="ghost" disabled={pending} onClick={switchAccount}>
          Use another account
        </AuthButton>
      </div>
    </AuthCard>
  );
}
