import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { getRequestHeader, getRequestHeaders } from "@tanstack/react-start/server";
import { z } from "zod";
import { assertSameOrigin } from "../auth/session";
import { fail } from "./guard";
import { validate } from "./schemas";
import { submitAccessRequest } from "../services/access-requests";
import { COUNTRIES } from "../shared/countries";
import { emailSchema } from "../shared/schemas";

// Public: no session. `website` is a honeypot the form hides from people; a bot that fills it gets the normal answer and nothing is saved.
export const requestAccessFn = createServerFn({ method: "POST" })
  .validator(
    validate(
      z.object({
        name: z.string().trim().min(1).max(100),
        email: emailSchema,
        company: z.string().trim().min(1).max(120),
        country: z.enum(COUNTRIES),
        useCase: z.string().trim().min(1).max(1000),
        website: z.string().max(200).optional(),
      }),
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
