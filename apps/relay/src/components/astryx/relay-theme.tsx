import { LinkProvider } from "@astryxdesign/core/Link";
import { Theme } from "@astryxdesign/core/theme";
import { relayTheme } from "./theme/relay";
import { type ReactNode, useSyncExternalStore } from "react";
import { RouterLink } from "./router-link";
import { ToastBridge } from "../kit/toast";

const watchDarkClass = (changed: () => void) => {
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, { attributeFilter: ["class"] });
  return () => observer.disconnect();
};

// The theme is themes/relay.ts, built by `pnpm theme:build`.
export function RelayTheme({ children }: { children: ReactNode }) {
  const dark = useSyncExternalStore(watchDarkClass, () => document.documentElement.classList.contains("dark"), () => true);
  return (
    <Theme theme={relayTheme} mode={dark ? "dark" : "light"}>
      <LinkProvider component={RouterLink}>
        <ToastBridge />
        {children}
      </LinkProvider>
    </Theme>
  );
}
