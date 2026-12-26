import { createFileRoute } from "@tanstack/react-router";
import { RequestAccessForm } from "../components/landing/request-access-form";
import { breadcrumb, FONT_PRELOAD, shareImage } from "../components/landing/public-head";
import { PublicPage } from "../components/landing/site-header";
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
      ...shareImage("og-access.png", "Request access to Relay: tell us what you send."),
    ],
    links: [{ rel: "canonical", href: `${SITE_ORIGIN}/request-access` }, FONT_PRELOAD],
    scripts: [breadcrumb("Request access", "/request-access")],
  }),
  component: RequestAccess,
});

function RequestAccess() {
  return (
    <PublicPage>
      <div className="wrap ask">
        <div className="intro">
          <h1>Tell us what you send</h1>
          <p className="lead">Relay is in closed beta. Say what you send and from where, and we will set up your workspace.</p>
        </div>
        <RequestAccessForm />
      </div>
    </PublicPage>
  );
}
