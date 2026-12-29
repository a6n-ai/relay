import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { navigationCodeSplitting } from "@foundry/navigation/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { defineConfig } from "vitest/config";
import { stylexVite } from "./scripts/lib/stylex.ts";

const securityMigrations = await readD1Migrations("./drizzle/security");
const coreMigrations = await readD1Migrations("./drizzle/core");

export default defineConfig({
  // The first request in each file cold-starts the Worker bundle (about 7s locally, three times that on a loaded CI runner running 100+ files), so 5s and 20s were both too tight.
  test: { testTimeout: 60_000, hookTimeout: 60_000 },
  plugins: [
    stylexVite(false),
    // Same split as vite.config.ts: a page that is its own loading state breaks without it.
    tanstackStart({ router: { codeSplittingOptions: navigationCodeSplitting } }),
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        d1Databases: ["SECURITY_DB", "CORE_DB"],
        // The real target is the tiffin-grab Worker, which the test runtime does not run; tests inject their own fake.
        serviceBindings: {
          EDITOR: () => new Response("<title>Editor</title>", { headers: { "content-type": "text/html" } }),
          TIFFIN_AUDIENCE: () => new Response("no audience in tests", { status: 503 }),
          GHARKA_AUDIENCE: () => new Response("no audience in tests", { status: 503 }),
        },
        bindings: {
          TEST_SECURITY_MIGRATIONS: securityMigrations,
          TEST_CORE_MIGRATIONS: coreMigrations,
          OTP_MAILER: "memory",
          INVITE_MAILER: "memory",
          SES_TRANSPORT: "memory",
          SES_EVENT_TOPIC_ARNS: "arn:aws:sns:ap-south-1:947042607945:relay-ses-events",
          BETTER_AUTH_SECRET: "relay-test-secret-relay-test-secret-relay",
          BETTER_AUTH_URL: "http://localhost",
          SEED_SECRET: "test-seed-secret-7Hq2vLx9",
          INTERNAL_SECRET: "test-internal-secret-4Lm8pQw2",
          WEBHOOK_SECRET_KEY: "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=",
          WHATSAPP_APP_SECRET: "test-app-secret",
          WHATSAPP_VERIFY_TOKEN: "test-verify-token",
          WHATSAPP_TOKEN_KEY: "Hx4dHBsaGRgXFhUUExIREA8ODQwLCgkIBwYFBAMCAQA=",
          UNSUBSCRIBE_SECRET: "sJndhhCU1+8YgHoYt/G7fKwRvSbciKHC/P1iRnbIYmQ=",
        },
      },
    }),
  ],
});
