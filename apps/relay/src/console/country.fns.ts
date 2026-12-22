import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { read, run } from "./guard";
import { READ, WRITE } from "./needs";
import { getCountry, setMailingCountry } from "../services/country";
import { validate } from "./schemas";

export const fetchCountry = createServerFn({ method: "GET" }).handler(() => read(READ("tenant", "read"), (p) => getCountry(env, p)));

export const setCountryFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ country: z.string().max(2) })))
  .handler(({ data }) => run(WRITE("organization", "update"), (p) => setMailingCountry(env, p, data.country)));
