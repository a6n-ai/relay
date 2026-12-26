import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { jwt } from "better-auth/plugins/jwt";
import type { Env } from "../env";
import { AI_SCOPES } from "../shared/ai-scopes";

export const MCP_PATH = "/mcp";
export const mcpResource = (env: Env) => new URL(MCP_PATH, env.BETTER_AUTH_URL).href;

const METADATA_TIMEOUT_MS = 5_000;

// A client names itself by a URL we fetch. Workers cannot reach private networks, and a redirect is refused so the URL shown is the one read.
const fetchClientMetadata: typeof fetch = (input, init) =>
  fetch(input, { ...init, redirect: "manual", signal: init?.signal ?? AbortSignal.timeout(METADATA_TIMEOUT_MS) });

const SCOPES = [...Object.keys(AI_SCOPES), "offline_access"];

// Lets an AI client act for a signed-in person after they agree on /connect. What it may do is still that person's role, checked on every call.
export const aiClientPlugins = (env: Env) =>
  [
    jwt({ disableSettingJwtHeader: true }),
    mcp({
      loginPage: "/sign-in",
      consentPage: "/connect",
      resource: mcpResource(env),
      scopes: SCOPES,
      // Many clients cannot publish a metadata URL yet, so they register themselves. A registration alone grants nothing.
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      clientRegistrationDefaultScopes: SCOPES,
      clientRegistrationAllowedScopes: SCOPES,
      grantTypes: ["authorization_code", "refresh_token"],
    }),
    cimd({ fetchClientMetadataResource: fetchClientMetadata, metadataProfile: "mcp-2026-07-28" }),
  ] as const;
