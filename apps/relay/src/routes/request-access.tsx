import { createFileRoute } from "@tanstack/react-router";
import { RequestAccessForm } from "../components/landing/request-access-form";
import { PublicPage, Wrap } from "../components/landing/site-header";
import { SITE_ORIGIN } from "../shared/site";

const TITLE = "Request access to Relay";
const DESCRIPTION = "Relay is in closed beta. Tell us what you send and we will set up your workspace.";

export const Route = createFileRoute("/request-access")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:url", content: `${SITE_ORIGIN}/request-access` },
    ],
    links: [{ rel: "canonical", href: `${SITE_ORIGIN}/request-access` }],
  }),
  component: RequestAccess,
});

function RequestAccess() {
  return (
    <PublicPage>
      <Wrap className="grid gap-10 py-14 sm:py-20 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <h1 className="text-balance text-display-s font-semibold leading-tight tracking-tighter">Request access</h1>
          <p className="mt-4 max-w-md text-lede text-muted-foreground">
            Relay is in closed beta. Tell us what you send and from where, and we will set up your workspace.
          </p>
        </div>
        <div className="lg:col-span-6 lg:col-start-7">
          <RequestAccessForm />
        </div>
      </Wrap>
    </PublicPage>
  );
}
