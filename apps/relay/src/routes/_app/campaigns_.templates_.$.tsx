import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/campaigns_/templates_/$")({
  beforeLoad: ({ location }) => {
    throw redirect({ href: location.href.replace("/campaigns/templates", "/templates"), replace: true });
  },
});
