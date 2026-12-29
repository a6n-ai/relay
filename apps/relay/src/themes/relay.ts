// Relay's theme: Astryx neutral with a blue accent and blue hover, the Allo font, and a black side nav in dark mode.
// Change the look here only, then run `pnpm theme:build`.
import { defineTheme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral";

// [light, dark]. The light blue is darker so white text on it stays readable.
const BLUE: [string, string] = ["#1a63d8", "#4c8dff"];
const blueAt = (light: string, dark: string): [string, string] => [`${BLUE[0]}${light}`, `${BLUE[1]}${dark}`];

const FONT = { family: "var(--allo-font)", fallbacks: "system-ui, sans-serif" };

export const relayTheme = defineTheme({
  name: "relay",
  extends: neutralTheme,
  // Set as typography, not tokens: neutral's touch-screen rules rebuild the font tokens from this.
  typography: { body: FONT, heading: FONT, code: FONT },
  tokens: {
    "--color-accent": BLUE,
    "--color-text-accent": BLUE,
    "--color-icon-accent": BLUE,
    "--color-on-accent": ["#ffffff", "#05122b"],
    "--color-accent-muted": blueAt("1f", "2e"),
    "--color-overlay-hover": blueAt("14", "1f"),
    "--color-overlay-pressed": blueAt("29", "33"),
  },
  components: {
    "side-nav": {
      // #0a0a0a is the landing page's background (landing.css).
      base: { backgroundColor: "light-dark(var(--color-background-surface), #0a0a0a)" },
    },
    "side-nav-item": {
      selected: { backgroundColor: "var(--color-accent-muted)", color: "var(--color-text-accent)" },
    },
  },
});
