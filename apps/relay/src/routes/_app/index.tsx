import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { fetchOverview } from "../../console/overview.fns";
import { FONT_PRELOAD, shareImage } from "../../components/landing/public-head";
import { SITE_ORIGIN } from "../../shared/site";

// Overview and its shell pieces load only when it renders, never on the signed-out landing page.
const OverviewView = lazy(() => import("../../components/overview"));
const OverviewSkeleton = lazy(() =>
  import("../../components/page/page-skeleton").then(({ CardsSkeleton }) => ({ default: () => <CardsSkeleton /> })),
);

const DESCRIPTION = "Relay sends email for your product and logs what happens to it. Send with an API key or a Cloudflare service binding, and run it from a console. In closed beta.";

const landingHead = () => ({
  meta: [
    { title: "Relay: email for your product, on record" },
    { name: "description", content: DESCRIPTION },
    { property: "og:type", content: "website" },
    { property: "og:site_name", content: "Relay" },
    { property: "og:title", content: "Relay: email for your product, on record" },
    { property: "og:description", content: DESCRIPTION },
    { property: "og:url", content: SITE_ORIGIN },
    ...shareImage("og.png", "Relay: every handoff your email makes, on record."),
    { name: "twitter:title", content: "Relay: email for your product, on record" },
    { name: "twitter:description", content: DESCRIPTION },
  ],
  links: [
    { rel: "canonical", href: SITE_ORIGIN },
    FONT_PRELOAD,
  ],
  scripts: [
    {
      type: "application/ld+json",
      children: JSON.stringify({
        "@context": "https://schema.org",
        "@type": "SoftwareApplication",
        name: "Relay",
        url: SITE_ORIGIN,
        description: DESCRIPTION,
        applicationCategory: "DeveloperApplication",
        operatingSystem: "Web",
        publisher: { "@type": "Organization", name: "a6n", url: "https://a6n.ai" },
      }),
    },
  ],
});

export const Route = createFileRoute("/_app/")({
  staticData: { title: "Overview", copy: "How your messages are doing this month." },
  // Marketing meta applies only when the landing page renders, not to the signed-in Overview.
  head: ({ match }: { match: { context: { landing?: boolean } } }) => (match.context.landing ? landingHead() : {}),
  // A signed-out visitor sees the landing page, but child loaders still run; skip the fetch for them.
  loader: ({ context }) => (context.shell ? fetchOverview() : (null as never)),
  pendingComponent: () => (
    <Suspense fallback={null}>
      <OverviewSkeleton />
    </Suspense>
  ),
  component: Overview,
});

function Overview() {
  const overview = Route.useLoaderData();
  const { shell } = Route.useRouteContext();
  return (
    <Suspense fallback={null}>
      <OverviewView overview={overview} shell={shell} />
    </Suspense>
  );
}

