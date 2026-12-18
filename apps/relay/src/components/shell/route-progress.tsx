import { useRouterState } from "@tanstack/react-router";

// A page change waits on the shell lookup before any page skeleton can show, so the bar answers the tap at once.
// Same-page refreshes (the mail poll, the reload button) leave the location alone and stay silent.
export function RouteProgress() {
  const navigating = useRouterState({ select: (s) => s.status === "pending" && s.location.href !== s.resolvedLocation?.href });
  if (!navigating) return null;
  return (
    <div role="progressbar" aria-label="Loading page" className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden bg-foreground/10 opacity-0 animate-[route-progress-show_0s_150ms_forwards]">
      <div className="h-full w-1/3 animate-[route-progress_1s_ease-in-out_infinite] bg-foreground motion-reduce:w-full motion-reduce:animate-none" />
    </div>
  );
}
