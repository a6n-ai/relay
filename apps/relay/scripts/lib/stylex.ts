import stylex from "@stylexjs/unplugin";

// Astryx templates style with StyleX, which must be compiled; the Astryx packages themselves ship built CSS.
export const stylexVite = (dev: boolean) => stylex.vite({ dev, useCSSLayers: true, devMode: "css-only" });
