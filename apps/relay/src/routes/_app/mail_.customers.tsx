import { createFileRoute, redirect } from "@tanstack/react-router";
import { str } from "../../components/lib/route-search";

// Customers are contacts in Audience now; old links and bookmarks land there.
export const Route = createFileRoute("/_app/mail_/customers")({
  beforeLoad: ({ location }) => {
    const old = location.search as Record<string, unknown>;
    throw redirect({ to: "/audience", search: { q: str(old.c) ?? str(old.q), section: str(old.section), tag: str(old.tag) }, replace: true });
  },
});
