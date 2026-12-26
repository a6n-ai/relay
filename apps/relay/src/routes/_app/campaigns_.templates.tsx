import { createFileRoute, redirect } from "@tanstack/react-router";

// Templates moved out of Campaigns; saved links still work.
export const Route = createFileRoute("/_app/campaigns_/templates")({
  beforeLoad: ({ location }) => {
    throw redirect({ href: location.href.replace("/campaigns/templates", "/templates"), replace: true });
  },
});
