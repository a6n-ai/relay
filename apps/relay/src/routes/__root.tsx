import { Toaster } from "@foundry/ui/admin/toast";
import { InlineScript } from "@foundry/ui/inline-script";
import { createRootRoute, HeadContent, Link, Outlet, Scripts } from "@tanstack/react-router";
import { type ReactNode, useEffect } from "react";
import { DEFAULT_PREVIEW, ICONS } from "../components/landing/public-head";
import { themeBootScript } from "../components/shell/theme";
import { StateMessage } from "../components/page/denied-state";
import appCss from "../styles.css?url";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Relay" },
      ...DEFAULT_PREVIEW,
    ],
    links: [...ICONS, { rel: "stylesheet", href: appCss }],
  }),
  component: RootComponent,
  notFoundComponent: NotFound,
});

function NotFound() {
  useEffect(() => {
    document.title = "Page not found · Relay";
  }, []);
  return (
    <StateMessage as="main" title="Page not found" body="It doesn't exist or has moved.">
      <Link to="/" className="inline-flex min-h-6 items-center justify-center text-sm underline">
        Back to Relay
      </Link>
    </StateMessage>
  );
}

function RootComponent() {
  return (
    <RootDocument>
      <Outlet />
      <Toaster />
    </RootDocument>
  );
}

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
  // StyleX's reload client rewrites the stylesheet link, so it starts only after hydration has compared it.
  useEffect(() => {
    const client = "/@id/virtual:stylex:css-only";
    if (import.meta.env.DEV) void import(/* @vite-ignore */ client);
  }, []);
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <InlineScript html={themeBootScript} />
        <HeadContent />
        {/* The dev server serves compiled StyleX here; a build appends it to the app's CSS. */}
        {import.meta.env.DEV ? <link rel="stylesheet" href="/virtual:stylex.css" /> : null}
      </head>
      <body className="admin-ui">
        {children}
        <Scripts />
      </body>
    </html>
  );
}
