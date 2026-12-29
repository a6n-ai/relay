import { defineConfig } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { navigationCodeSplitting } from "@foundry/navigation/vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { stylexVite } from "./scripts/lib/stylex.ts";
import { DEV_OTP_FILE_PATTERN } from "./scripts/lib/dev-otp.ts";

// The dev OTP route is left out of the production route tree; the dev server keeps it.
export default defineConfig(({ mode }) => ({
  // Vite leaves server builds unminified. keepNames because AppError takes its `name` from the class, and logs print it.
  environments: { ssr: { build: { minify: true, rolldownOptions: { output: { keepNames: true } } } } },
  plugins: [
    stylexVite(mode !== "production"),
    tailwindcss(),
    cloudflare({ viteEnvironment: { name: "ssr" } }),
    tanstackStart({
      router: { routeFileIgnorePattern: mode === "production" ? DEV_OTP_FILE_PATTERN : undefined, codeSplittingOptions: navigationCodeSplitting },
    }),
    react(),
  ],
}));
