import { LinkProvider } from "@astryxdesign/core/Link";
import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import { type ReactNode, useSyncExternalStore } from "react";
import { RouterLink } from "./router-link";
import { ToastBridge } from "../kit/toast";

const watchDarkClass = (changed: () => void) => {
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, { attributeFilter: ["class"] });
  return () => observer.disconnect();
};

// Astryx's neutral theme as shipped. Relay's brand is monochrome, so it overrides nothing.
export function RelayTheme({ children }: { children: ReactNode }) {
  const dark = useSyncExternalStore(watchDarkClass, () => document.documentElement.classList.contains("dark"), () => true);
  return (
    <Theme theme={neutralTheme} mode={dark ? "dark" : "light"}>
      <LinkProvider component={RouterLink}>
        <ToastBridge />
        {children}
      </LinkProvider>
    </Theme>
  );
}
