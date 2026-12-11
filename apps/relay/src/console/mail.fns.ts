import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { orMissing, read } from "./guard";
import { READ } from "./needs";
import { getMessage } from "../services/inbox";
import { getThread, listThreads } from "../services/mail";
import { appId, validate } from "./schemas";
import { id } from "../services/schemas";
import { MAIL_TABS } from "../shared/mail";

const MAIL_READ = READ("mailbox", "read");

export const fetchThreads = createServerFn({ method: "GET" })
  .validator(
    validate(
      z.object({
        tab: z.enum(MAIL_TABS).default("all"),
        appId: appId.optional(),
        addressId: id.optional(),
        cursor: z.string().max(64).optional(),
      }),
    ),
  )
  .handler(({ data }) =>
    read(MAIL_READ, (p) =>
      listThreads(env, p, {
        tab: data.tab,
        appId: data.appId,
        addressId: data.addressId,
        cursor: data.cursor,
      }),
    ),
  );

export const fetchThread = createServerFn({ method: "GET" })
  .validator(validate(z.object({ threadId: id })))
  .handler(({ data }) =>
    read(
      MAIL_READ,
      orMissing(async (p) => ({ thread: await getThread(env, p, data.threadId) })),
    ),
  );

export const fetchMailMessageImages = createServerFn({ method: "GET" })
  .validator(validate(z.object({ id })))
  .handler(({ data }) =>
    read(
      MAIL_READ,
      orMissing(async (p) => {
        const msg = await getMessage(env, p, data.id, { images: true });
        return { htmlSafe: msg.htmlSafe, blockedRemote: msg.blockedRemote };
      }),
    ),
  );
