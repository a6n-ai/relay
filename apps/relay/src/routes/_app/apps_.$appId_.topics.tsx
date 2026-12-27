import { createFileRoute, redirect } from "@tanstack/react-router";

// Topics live under Audience now; old links and bookmarks land there.
export const Route = createFileRoute("/_app/apps_/$appId_/topics")({
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/topics", search: { appId: params.appId }, replace: true });
  },
});
