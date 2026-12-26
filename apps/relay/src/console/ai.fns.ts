import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { fail, userSession } from "./guard";
import { validate } from "./schemas";
import { aiRequest, disconnectAiClient, listAiClients, type AiRequestView } from "../services/ai-clients";
import { RelayError } from "../shared/errors";

const clientId = z.string().min(1).max(2048);

// "signed-out" sends the visitor to sign in; null means the link is broken or too old.
export const fetchAiRequest = createServerFn({ method: "GET" })
  .validator(validate(z.object({ clientId, redirectUri: z.string().max(2048), scope: z.string().max(500) })))
  .handler(async ({ data }): Promise<AiRequestView | "signed-out" | null> => {
    try {
      const { userId } = await userSession();
      return await aiRequest(env, userId, data);
    } catch (err) {
      if (err instanceof RelayError && err.status === 401) return "signed-out";
      if (err instanceof RelayError && err.status === 404) return null;
      fail(err);
    }
  });

export const fetchAiClients = createServerFn({ method: "GET" }).handler(async () => {
  try {
    return { clients: await listAiClients(env, (await userSession()).userId), url: new URL("/mcp", env.BETTER_AUTH_URL).href };
  } catch (err) {
    fail(err);
  }
});

export const disconnectAiClientFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ clientId })))
  .handler(async ({ data }) => {
    try {
      await disconnectAiClient(env, (await userSession({ write: true })).userId, data.clientId);
    } catch (err) {
      fail(err);
    }
  });
