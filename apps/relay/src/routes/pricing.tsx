import { createFileRoute } from "@tanstack/react-router";
import { Finale } from "../components/landing/finale";
import { Month } from "../components/landing/month";
import { Numbered } from "../components/landing/numbered";
import { breadcrumb, FONT_PRELOAD, shareImage } from "../components/landing/public-head";
import { PublicPage, RequestAccess } from "../components/landing/site-header";
import { SITE_ORIGIN } from "../shared/site";

const TITLE = "Relay pricing";
const DESCRIPTION = "Relay is in closed beta. Beta workspaces are invoiced by hand while billing is built.";

const STEPS = [
  { title: "You tell us what you send", line: "Receipts and codes from your app, campaigns to your own segments, or both. One workspace covers them." },
  { title: "We agree a plan", line: "The quote is for your volume. There is no card form to fill in." },
  { title: "We invoice you by hand", line: "In Canadian dollars, US dollars or Indian rupees." },
] as const;

export const Route = createFileRoute("/pricing")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:url", content: `${SITE_ORIGIN}/pricing` },
      ...shareImage("og-pricing.png", "Relay pricing: priced with you, while we’re in beta."),
    ],
    links: [{ rel: "canonical", href: `${SITE_ORIGIN}/pricing` }, FONT_PRELOAD],
    scripts: [breadcrumb("Pricing", "/pricing")],
  }),
  component: Pricing,
});

function Pricing() {
  return (
    <PublicPage inverted>
      <section className="wrap page-head" aria-labelledby="pricing">
        <h1 id="pricing">Priced with you, while we’re in beta</h1>
        <div className="pitch">
          <p>Relay is in closed beta, so there are no public plans yet. Tell us what you send and we will quote you.</p>
          <RequestAccess hero />
        </div>
      </section>

      <div className="wrap">
        <Month />
      </div>

      <section className="wrap" aria-labelledby="mailboxes">
        <h2 id="mailboxes" className="said">
          Mailboxes are priced by the GB. <span>Not by the seat, so adding a teammate costs nothing. Up to 100 in beta.</span>
        </h2>
      </section>

      <section className="wrap" aria-labelledby="how">
        <h2 id="how">From first email to first invoice</h2>
        <Numbered steps={STEPS} />
      </section>

      <Finale title="Get a quote for your volume" line="Tell us what you send and roughly how much. We reply by email." />
    </PublicPage>
  );
}
