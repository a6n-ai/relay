import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { orMissing, read, run } from "./guard";
import { READ, WRITE } from "./needs";
import { getMessage } from "../services/inbox";
import { composeBoxes, composeMessage, getThread, listThreads, mailRail, markThreadRead, replyToThread } from "../services/mail";
import { appId, validate } from "./schemas";
import { id } from "../services/schemas";
import { MAIL_TABS } from "../shared/mail";
import { attachmentsSchema } from "../shared/schemas";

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

export const fetchMailRail = createServerFn({ method: "GET" })
  .validator(validate(z.object({ appId: appId.optional() })))
  .handler(({ data }) => read(MAIL_READ, (p) => mailRail(env, p, { appId: data.appId })));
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

export const replyFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ threadId: id, text: z.string().trim().min(1).max(20_000), html: z.string().max(200_000).optional(), attachments: attachmentsSchema.optional(), idempotencyKey: z.string().min(8).max(64) })))
  .handler(({ data }) => run(WRITE("mailbox", "send"), (p) => replyToThread(env, p, data)));
export const setThreadReadFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ threadId: id, read: z.boolean() })))
  .handler(({ data }) => run(WRITE("mailbox", "read"), (p) => markThreadRead(env, p, data.threadId, data.read)));
export const fetchComposeBoxes = createServerFn({ method: "GET" }).handler(() => read(READ("mailbox", "send"), (p) => composeBoxes(env, p)));
export const composeFn = createServerFn({ method: "POST" })
  .validator(
    validate(
      z.object({
        addressId: id,
        to: z.email().max(254),
        subject: z.string().trim().min(1).max(200),
        text: z.string().trim().min(1).max(20_000),
        html: z.string().max(200_000).optional(),
        idempotencyKey: z.string().min(8).max(64),
      }),
    ),
  )
  .handler(({ data }) => run(WRITE("mailbox", "send"), (p) => composeMessage(env, p, data)));
