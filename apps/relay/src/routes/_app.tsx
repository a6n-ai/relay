import { createFileRoute, redirect, useLocation, useRouter } from "@tanstack/react-router";
import { lazy, Suspense, useEffect } from "react";
import { AppError } from "../components/page/denied-state";
import { Landing } from "../components/landing/landing";
import { signInRedirect } from "../components/lib/sign-in-redirect";
import { onShellChange, shellCache } from "../components/lib/shell-cache";
import { followWorkspace } from "../components/lib/tab-workspace";

// Console code loads only for signed-in visitors, so the landing page ships none of it.
const ConsoleLayout = lazy(() => import("../components/shell/console-layout"));

export const Route = createFileRoute("/_app")({
  beforeLoad: async ({ location, matches, preload }) => {
    const shell = await shellCache.get(location.href, { preload });
    // `never` keeps child routes typed with a non-null shell.
    if (!shell && location.pathname === "/") return { shell: null as never, landing: true };
    if (!shell) throw signInRedirect(location);
    // Pages declare `allowsNoWorkspace`; the platform admin page covers every workspace, so an admin with no membership can still open it.
    const open = matches.some((m) => {
      const allows = m.staticData?.allowsNoWorkspace;
      return allows === true || (allows === "platform" && shell.platformAdmin);
    });
    if (!shell.active && !open) throw redirect({ to: "/no-workspace" });
    return { shell, landing: false };
  },
  component: AppLayout,
  errorComponent: AppError,
});

function AppLayout() {
  const { shell, landing } = Route.useRouteContext();
  const href = useLocation({ select: (l) => l.href });
  const router = useRouter();
  useEffect(() => {
    onShellChange(() => void router.invalidate());
    if (shell && !landing) shellCache.seed(href, shell);
  }, []); // only the first load seeds; later loads fill the cache themselves
  const active = landing ? null : shell?.active;
  useEffect(() => followWorkspace(router, active ?? null), [router, active?.id]);
  if (!shell || landing) return <Landing />;
  return (
    <Suspense fallback={null}>
      <ConsoleLayout shell={shell} />
    </Suspense>
  );
}
