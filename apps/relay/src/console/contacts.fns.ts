import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { createContact, deleteContact, getContact, listContacts, updateContactDetails } from "../services/contacts";
import { contactInput, id } from "../services/schemas";
import { LABEL_MAX } from "../shared/limits";
import { CONTACT_STATUSES } from "../shared/views";
import { orMissing, read, run } from "./guard";
import { READ, WRITE } from "./needs";
import { validate } from "./schemas";

const VIEW = READ("segment", "read");
const EDIT = WRITE("segment", "write");

export const fetchContacts = createServerFn({ method: "GET" })
  .validator(
    validate(
      z.object({
        q: z.string().trim().max(80).optional(),
        segmentId: id.optional(),
        status: z.enum(CONTACT_STATUSES).optional(),
        section: z.string().max(LABEL_MAX).optional(),
        tag: z.string().max(LABEL_MAX).optional(),
        cursor: z.string().max(40).optional(),
      }),
    ),
  )
  .handler(({ data }) => read(VIEW, (p) => listContacts(env, p, data)));

export const fetchContact = createServerFn({ method: "GET" })
  .validator(validate(z.object({ id })))
  .handler(({ data }) => read(VIEW, orMissing((p) => getContact(env, p, data.id))));

export const createContactFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ contact: contactInput })))
  .handler(({ data }) => run(EDIT, (p) => createContact(env, p, data.contact)));

export const updateContactDetailsFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id, contact: contactInput })))
  .handler(({ data }) => run(EDIT, (p) => updateContactDetails(env, p, data.id, data.contact)));

export const deleteContactFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id })))
  .handler(({ data }) => run(EDIT, (p) => deleteContact(env, p, data.id)));
