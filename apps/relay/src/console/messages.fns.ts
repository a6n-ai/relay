import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { orMissing, read } from "./guard";
import { READ } from "./needs";
import { getMessage, listBounces, listMessages } from "../services/inbox";
import { appId, validate } from "./schemas";
import { id } from "../services/schemas";
import { SHOWN_STATUSES } from "../shared/mail";
import { allows } from "../shared/permissions";
import { RelayError } from "../shared/errors";

const LOG_READ = READ("log", "read");
const MAIL_READ = READ("mailbox", "read");

// Null means the role cannot read this direction (billing on inbound): the page shows a denied state.
export const fetchMessages = createServerFn({ method: "GET" })
  .validator(
    validate(
      z.object({
        dir: z.enum(["in", "out"]),
        app: appId.optional(),
        status: z.enum(SHOWN_STATUSES).optional(),
        email: z.string().max(254).optional(),
        addressId: id.optional(),
        cursor: z.string().max(64).optional(),
      }),
    ),
  )
  .handler(({ data }) =>
    read(data.dir === "out" ? LOG_READ : MAIL_READ, (p) =>
      listMessages(env, p, {
        direction: data.dir,
        appId: data.app,
        status: data.status === "opened" ? "sent" : data.status,
        opened: data.status === "opened" ? true : data.status === "sent" ? false : undefined,
        email: data.email,
        addressId: data.addressId,
        cursor: data.cursor,
      }),
    ),
  );

export const fetchBounces = createServerFn({ method: "GET" })
  .validator(validate(z.object({ domain: z.string().max(253).optional(), q: z.string().max(254).optional(), cursor: z.string().max(64).optional() })))
  .handler(({ data }) => read(LOG_READ, (p) => listBounces(env, p, data)));

// Null means denied; { missing: true } means the message does not exist or is not visible to this reader.
export const fetchMessage = createServerFn({ method: "GET" })
  .validator(validate(z.object({ id, images: z.boolean().optional() })))
  .handler(({ data }) =>
    read(
      {},
      orMissing(async (p) => {
        if (!allows(p.grants ?? [], { log: ["read"] }) && !allows(p.grants ?? [], { mailbox: ["read"] })) {
          throw new RelayError("forbidden");
        }
        return { message: await getMessage(env, p, data.id, { images: data.images === true }) };
      }),
    ),
  );
