import { createFileRoute, notFound } from "@tanstack/react-router";
import { NotFoundPage } from "../components/landing/not-found-page";
import { FONT_PRELOAD } from "../components/landing/public-head";

// Every address no other route claims. A route of its own, so its styles load with the page and stay out of the console.
export const Route = createFileRoute("/$")({
  loader: () => {
    throw notFound();
  },
  head: () => ({
    meta: [
      { title: "Page not found | Relay" },
      { name: "description", content: "There is no Relay page at this address." },
      { name: "robots", content: "noindex" },
    ],
    links: [FONT_PRELOAD],
  }),
  notFoundComponent: NotFoundPage,
});
