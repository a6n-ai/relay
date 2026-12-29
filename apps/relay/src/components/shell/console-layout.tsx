import { NavigationProgress } from "@foundry/navigation/progress";
import { ConsoleRouterProvider } from "@foundry/ui/admin/router";
import { Outlet, useRouterState } from "@tanstack/react-router";
import { Suspense } from "react";
import { RelayTheme } from "../astryx/relay-theme";
import { PageFallback } from "../page/page-skeleton";
import { AppShell } from "./app-shell";
import { FindPalette } from "./find-palette";
import { consoleRouter } from "./console-router";
import { type Shell } from "../../shared/views";

export default function ConsoleLayout({ shell }: { shell: Shell }) {
  return (
    <ConsoleRouterProvider router={consoleRouter}>
      <RelayTheme>
        <AppShell shell={shell} find={<FindPalette shell={shell} />}>
          {/* A page's own loading state ships in the page's lazy chunk, so before that arrives this one holds its place; without it the whole console goes blank. */}
          <Suspense fallback={<PageFallback />}>
            <Outlet />
          </Suspense>
        </AppShell>
      </RelayTheme>
      <NavigationProgress useRouterState={useRouterState} />
    </ConsoleRouterProvider>
  );
}
