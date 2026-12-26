import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { getRequestHeader, getRequestHeaders } from "@tanstack/react-start/server";
import { z } from "zod";
import { assertSameOrigin } from "../auth/session";
import { fail } from "./guard";
import { validate } from "./schemas";
import { accessRequestInput, submitAccessRequest } from "../services/access-requests";

// Public: no session. `website` is a honeypot the form hides from people; a bot that fills it gets the normal answer and nothing is saved.
export const requestAccessFn = createServerFn({ method: "POST" })
  .validator(
    validate(
      accessRequestInput.extend({ website: z.string().max(200).optional() }),
    ),
  )
  .handler(async ({ data }) => {
    try {
      assertSameOrigin(env, getRequestHeaders());
      if (data.website) return { ok: true as const };
      await submitAccessRequest(env, data, getRequestHeader("cf-connecting-ip") ?? null);
      return { ok: true as const };
    } catch (err) {
      return fail(err);
    }
  });
