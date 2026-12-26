import { NavigationProgress } from "@foundry/navigation/progress";
import { ConsoleRouterProvider } from "@foundry/ui/admin/router";
import { Toaster } from "@foundry/ui/admin/toast";
import { Outlet, useRouterState } from "@tanstack/react-router";
import { AppShell } from "./app-shell";
import { FindPalette } from "./find-palette";
import { consoleRouter } from "./console-router";
import { type Shell } from "../../shared/views";

export default function ConsoleLayout({ shell }: { shell: Shell }) {
  return (
    <ConsoleRouterProvider router={consoleRouter}>
      <AppShell shell={shell} find={<FindPalette shell={shell} />}>
        <Outlet />
      </AppShell>
      <NavigationProgress useRouterState={useRouterState} />
      <Toaster />
    </ConsoleRouterProvider>
  );
}
