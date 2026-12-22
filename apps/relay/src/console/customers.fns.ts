import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { orMissing, read, run } from "./guard";
import { READ, WRITE } from "./needs";
import { getCustomer, listCustomers, setCustomerLabels } from "../services/customers";
import { customerLabelsInput } from "../services/schemas";
import { validate } from "./schemas";

const MAIL_READ = READ("mailbox", "read");

export const fetchCustomers = createServerFn({ method: "GET" })
  .validator(validate(z.object({ q: z.string().trim().max(80).optional(), cursor: z.string().max(10).optional(), section: z.string().max(40).optional(), tag: z.string().max(40).optional() })))
  .handler(({ data }) => read(MAIL_READ, (p) => listCustomers(env, p, data)));

export const fetchCustomer = createServerFn({ method: "GET" })
  .validator(validate(z.object({ email: z.string().trim().max(320) })))
  .handler(({ data }) => read(MAIL_READ, orMissing((p) => getCustomer(env, p, data.email))));

export const updateCustomerLabelsFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ email: z.string().trim().max(320), labels: customerLabelsInput })))
  .handler(({ data }) => run(WRITE("mailbox", "send"), (p) => setCustomerLabels(env, p, data.email, data.labels)));
