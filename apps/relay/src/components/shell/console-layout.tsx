import { NavigationProgress } from "@foundry/navigation/progress";
import { ConsoleRouterProvider } from "@foundry/ui/admin/router";
import { Outlet, useRouterState } from "@tanstack/react-router";
import { RelayTheme } from "../astryx/relay-theme";
import { AppShell } from "./app-shell";
import { FindPalette } from "./find-palette";
import { consoleRouter } from "./console-router";
import { type Shell } from "../../shared/views";

export default function ConsoleLayout({ shell }: { shell: Shell }) {
  return (
    <ConsoleRouterProvider router={consoleRouter}>
      <RelayTheme>
        <AppShell shell={shell} find={<FindPalette shell={shell} />}>
          <Outlet />
        </AppShell>
      </RelayTheme>
      <NavigationProgress useRouterState={useRouterState} />
    </ConsoleRouterProvider>
  );
}
