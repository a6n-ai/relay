import { Button } from "@foundry/ui/admin/button";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PublicPage, Wrap } from "../components/landing/site-header";
import { SITE_ORIGIN } from "../shared/site";

const TITLE = "Relay pricing";
const DESCRIPTION = "Relay is in closed beta. Beta workspaces are invoiced by hand while billing is built.";

const POINTS = [
  { title: "Transactional and campaign mail", line: "Send receipts and codes from your app, and campaigns to your own lists, from one workspace." },
  { title: "Daily and monthly limits", line: "New workspaces start with a daily and a monthly sending limit. We raise them when your sending history supports it." },
  { title: "Invoiced by hand", line: "There is no card form yet. We agree a plan with you and invoice it in Canadian dollars, US dollars or Indian rupees." },
] as const;

export const Route = createFileRoute("/pricing")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:url", content: `${SITE_ORIGIN}/pricing` },
    ],
    links: [{ rel: "canonical", href: `${SITE_ORIGIN}/pricing` }],
  }),
  component: Pricing,
});

function Pricing() {
  return (
    <PublicPage>
      <Wrap className="py-14 sm:py-20">
        <h1 className="max-w-3xl text-balance text-display-m font-semibold leading-tight tracking-tighter">Pricing during the closed beta</h1>
        <p className="mt-4 max-w-xl text-lede text-muted-foreground">
          Relay is in closed beta, so there are no public plans yet. Tell us what you send and we will quote you.
        </p>
        <div className="mt-6">
          <Button size="lg" render={<Link to="/request-access" />}>
            Request access
          </Button>
        </div>
        <ul className="mt-14 grid gap-x-14 sm:grid-cols-3">
          {POINTS.map((p) => (
            <li key={p.title} className="border-t py-5">
              <h2 className="text-sm font-semibold">{p.title}</h2>
              <p className="mt-1.5 text-sm text-muted-foreground">{p.line}</p>
            </li>
          ))}
        </ul>
      </Wrap>
    </PublicPage>
  );
}
