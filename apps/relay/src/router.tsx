import { createRouter } from "@tanstack/react-router";
import { AppError } from "./components/page/denied-state";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  return createRouter({
    routeTree,
    scrollRestoration: true,
    defaultErrorComponent: AppError,
    // Hovering or touching a link loads its page first. Kept short so a page changed since (a delete, then back to the list) is never served old.
    defaultPreload: "intent",
    defaultPreloadStaleTime: 5_000,
    // A skeleton only appears for a slow load, and then stays long enough not to flash.
    defaultPendingMs: 500,
    defaultPendingMinMs: 300,
  });
}
