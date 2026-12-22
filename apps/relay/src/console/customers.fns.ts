import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { orMissing, read } from "./guard";
import { READ } from "./needs";
import { getCustomer, listCustomers } from "../services/customers";
import { validate } from "./schemas";

const MAIL_READ = READ("mailbox", "read");

export const fetchCustomers = createServerFn({ method: "GET" })
  .validator(validate(z.object({ q: z.string().trim().max(80).optional(), cursor: z.string().max(10).optional() })))
  .handler(({ data }) => read(MAIL_READ, (p) => listCustomers(env, p, data)));

export const fetchCustomer = createServerFn({ method: "GET" })
  .validator(validate(z.object({ email: z.string().trim().max(320) })))
  .handler(({ data }) => read(MAIL_READ, orMissing((p) => getCustomer(env, p, data.email))));
